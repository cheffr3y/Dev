import { launchBrowser, browserBaseUrl } from "../harness.mjs";
import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import {PrismaClient} from "@prisma/client";
import {PDFDocument} from "pdf-lib";
import {createCanvas} from "@napi-rs/canvas";

const db=new PrismaClient(),base=browserBaseUrl(),output="/tmp/invoice-archive-review";
const url=new URL(process.env.DATABASE_URL);assert.equal(process.env.PREP_DISPOSABLE_DB,"1");assert.equal(url.hostname,"127.0.0.1");assert.equal(url.pathname,"/prep_workflow_test");
await mkdir(output,{recursive:true});
// Roadmap 1.8: make the fictional scan and photo here when none are supplied, so the check runs anywhere (CI included).
// Scanner grain keeps the originals realistically large (under the 8 MB upload limit), so compression has something to do.
function fictionalPage(label){
 const canvas=createCanvas(1700,2200),ctx=canvas.getContext("2d"),grain=ctx.createImageData(1700,2200);
 for(let i=0;i<grain.data.length;i+=4){const v=238+Math.floor(Math.random()*14);grain.data[i]=grain.data[i+1]=grain.data[i+2]=v;grain.data[i+3]=255;}
 ctx.putImageData(grain,0,0);ctx.fillStyle="black";ctx.font="44px monospace";
 ["FICTIONAL INVOICE - QA ONLY",label,"77412 PEELED GARLIC 4/5LB 2 CS 60.00 120.00","TOTAL $120.00"].forEach((text,index)=>ctx.fillText(text,100,200+index*80));
 return canvas;
}
if(!existsSync(`${output}/invoice-scan.pdf`)){
 const pdf=await PDFDocument.create();
 for(const label of ["PAGE 1 OF 2","PAGE 2 OF 2"]){const image=await pdf.embedJpg(fictionalPage(label).toBuffer("image/jpeg",95));pdf.addPage([612,792]).drawImage(image,{x:0,y:0,width:612,height:792});}
 await writeFile(`${output}/invoice-scan.pdf`,await pdf.save());
}
if(!existsSync(`${output}/invoice-photo.jpg`))await writeFile(`${output}/invoice-photo.jpg`,fictionalPage("PHOTO").toBuffer("image/jpeg",100));
const browser=await launchBrowser();
const errors=[];let page;
async function login(role){const context=await browser.newContext({viewport:{width:1440,height:1000}});const p=await context.newPage();p.on("pageerror",e=>errors.push(e.message));await p.goto(`${base}/login`);await p.getByLabel("Email").fill(`${role}@local.test`);await p.getByLabel("Password").fill("local-smoke-only");await p.getByRole("button",{name:"Sign in",exact:true}).click();await p.waitForURL(`${base}/`);return p;}
try{
 page=await login("admin");
 await page.goto(`${base}/prep-orders/report/mappings`);await page.getByLabel("Code for Dairy",{exact:true}).fill("FOOD-DAIRY");await page.getByRole("button",{name:"Save accounting codes",exact:true}).click();
 await page.waitForTimeout(300);assert.equal((await db.accountingMapping.findUniqueOrThrow({where:{kind_sourceKey:{kind:"CATEGORY",sourceKey:"Dairy"}}})).code,"FOOD-DAIRY");
 const xlsx=await page.request.get(`${base}/prep-orders/report/export-xlsx?from=2026-12-01&to=2026-12-31`);assert.equal(xlsx.status(),200);for(const name of ["Executive Summary","Inter-Venue Transfers","Line-Item Detail"])assert.ok((await xlsx.body()).includes(Buffer.from(name)));
 const csv=await page.request.get(`${base}/prep-orders/report/export?from=2026-12-01&to=2026-12-31&table=Inter-Venue%20Transfers`);assert.ok((await csv.text()).startsWith('"Record ID","Date"'));
 const beforeDocuments=await db.invoiceDocument.count(),beforeBatches=await db.productionBatch.count(),beforePrices=JSON.stringify(await db.item.findMany({select:{id:true,unitCost:true},orderBy:{id:"asc"}}));
 await page.goto(`${base}/invoices`);
 assert.equal(await page.getByText(/OPENAI_API_KEY/).count(),0);assert.equal(await page.getByRole("button",{name:"Preview selected price changes",exact:true}).count(),0);
 await page.getByRole("button",{name:"+ Add Invoices",exact:true}).click();await page.getByLabel("Invoice PDF or photo",{exact:true}).setInputFiles(`${output}/invoice-scan.pdf`);await page.getByRole("button",{name:"Scan & review →",exact:true}).click();await page.waitForURL(/\/invoices\?.*id=/);
 const pdf=await db.invoiceDocument.findFirstOrThrow({where:{filename:"invoice-scan.pdf"}});assert.equal(pdf.pages,2);assert.ok(pdf.storedBytes<pdf.originalBytes);
 const image=page.getByLabel("invoice-scan.pdf, page 1",{exact:true});await image.waitFor();await page.waitForFunction(()=>document.querySelector('canvas[aria-label="invoice-scan.pdf, page 1"]')?.width > 300);
 await page.getByRole("region",{name:"Invoice source document",exact:true}).getByRole("status").waitFor({state:"hidden"});
 await page.screenshot({path:`${output}/desktop-archive.png`,fullPage:true});
 const download=await page.request.get(`${base}/api/invoices/file?id=${pdf.id}&download=1`);assert.equal(download.status(),200);assert.match(download.headers()["content-disposition"],/^attachment/);assert.equal((await download.body()).length,pdf.storedBytes);
 // Identical upload returns the same stored document even with another filename.
 const duplicate=await page.request.post(`${base}/api/invoices`,{multipart:{file:{name:"duplicate.pdf",mimeType:"application/pdf",buffer:await readFile(`${output}/invoice-scan.pdf`)}}});assert.equal((await duplicate.json()).id,pdf.id);assert.equal(await db.invoiceDocument.count(),beforeDocuments+1);
 const imageUpload=await page.request.post(`${base}/api/invoices`,{multipart:{file:{name:"invoice-photo.jpg",mimeType:"image/jpeg",buffer:await readFile(`${output}/invoice-photo.jpg`)}}});assert.equal(imageUpload.status(),200);const photo=await db.invoiceDocument.findUniqueOrThrow({where:{id:(await imageUpload.json()).id}});assert.equal(photo.mime,"image/jpeg");assert.ok(photo.storedBytes<photo.originalBytes);
 const fake=await page.request.post(`${base}/api/invoices`,{multipart:{file:{name:"bad.pdf",mimeType:"application/pdf",buffer:Buffer.from("not a real PDF")}}});assert.equal(fake.status(),400);
 const disabled=await page.request.post(`${base}/api/invoices`,{data:{operation:"preview",id:pdf.id}});assert.equal(disabled.status(),410);
 assert.equal(await db.productionBatch.count(),beforeBatches);assert.equal(JSON.stringify(await db.item.findMany({select:{id:true,unitCost:true},orderBy:{id:"asc"}})),beforePrices);
 // A response lost after storage must be retryable without duplicating the document.
 const bytes=await readFile(`${output}/invoice-scan.pdf`);
 let loseResponse=true;
 await page.route("**/api/invoices",async route=>{
  if(loseResponse&&route.request().headers()["accept"]==="application/x-ndjson"){
   loseResponse=false;await route.fetch();await route.abort("failed");
  }else await route.continue();
 });
 await page.getByRole("button",{name:"+ Add Invoices",exact:true}).click();
 await page.getByLabel("Notes (optional)",{exact:true}).fill("Queue snapshot");
 await page.getByLabel("Invoice PDF or photo",{exact:true}).setInputFiles([
  {name:"queue-lost.pdf",mimeType:"application/pdf",buffer:Buffer.concat([bytes,Buffer.from("\n%lost-response")])},
  {name:"queue-next.pdf",mimeType:"application/pdf",buffer:Buffer.concat([bytes,Buffer.from("\n%next-file")])},
 ]);
 await page.getByRole("button",{name:"Scan & review →",exact:true}).click();
 // The drawer closes on submit; the queue carries on, with its progress on the page.
 await page.getByRole("button",{name:"+ Add Invoices",exact:true}).click();await page.getByLabel("Notes (optional)",{exact:true}).fill("Changed after queueing");await page.keyboard.press("Escape");
 const queue=page.getByRole("list",{name:"File queue",exact:true});
 const lost=queue.locator("li").filter({hasText:"queue-lost.pdf"}),next=queue.locator("li").filter({hasText:"queue-next.pdf"});
 await lost.getByRole("alert").waitFor();
 await next.getByRole("status").filter({hasText:"Ready for review"}).waitFor();
 await lost.getByRole("button",{name:"Retry queue-lost.pdf",exact:true}).click();
 await lost.getByRole("status").filter({hasText:"Ready for review"}).waitFor();
 assert.equal(await db.invoiceDocument.count({where:{filename:"queue-lost.pdf"}}),1);
 assert.equal((await db.invoiceDocument.findFirstOrThrow({where:{filename:"queue-lost.pdf"}})).notes,"Queue snapshot");
 assert.equal((await db.invoiceDocument.findFirstOrThrow({where:{filename:"queue-next.pdf"}})).notes,"Queue snapshot");
 await page.unroute("**/api/invoices");
 const stream=await page.request.post(`${base}/api/invoices`,{headers:{Accept:"application/x-ndjson"},multipart:{file:{name:"queue-progress.pdf",mimeType:"application/pdf",buffer:Buffer.concat([bytes,Buffer.from("\n%progress")])}}});
 const events=(await stream.text()).trim().split("\n").map(line=>JSON.parse(line));
 assert.ok(events.some(event=>event.type==="progress"&&event.completed===2&&event.total===2));
 assert.equal(events.at(-1).type,"ready");
 assert.equal(await db.productionBatch.count(),beforeBatches);
 assert.equal(JSON.stringify(await db.item.findMany({select:{id:true,unitCost:true},orderBy:{id:"asc"}})),beforePrices);
 console.log("Batch upload continued after lost response; retry deduplicated storage and preserved metadata; PDF page progress streamed.");
 const staff=await login("staff");assert.equal((await staff.request.get(`${base}/api/invoices/file?id=${pdf.id}`)).status(),403);assert.equal((await staff.request.get(`${base}/api/invoices?id=${pdf.id}`)).status(),403);
 assert.equal((await staff.request.post(`${base}/api/invoice-review-draft`,{data:{}})).status(),403);
 assert.equal((await page.request.post(`${base}/api/invoice-review-draft`,{headers:{Origin:"https://foreign.test"},data:{}})).status(),403);
 const anon=await browser.newContext();assert.equal((await anon.request.post(`${base}/api/invoice-review-draft`,{data:{}})).status(),401);assert.equal((await anon.request.get(`${base}/api/invoices/file?id=${pdf.id}`)).status(),401);
 const mobile=await browser.newContext({viewport:{width:390,height:844},storageState:await page.context().storageState()});const phone=await mobile.newPage();await phone.goto(`${base}/invoices?id=${pdf.id}`);await phone.getByRole("button",{name:/View invoice · p/}).click();await phone.getByLabel("invoice-scan.pdf, page 1",{exact:true}).waitFor();await phone.screenshot({path:`${output}/mobile-archive.png`,fullPage:true});assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);console.log(`Compressed photo/PDF uploads, stored preview/download, duplicate detection, no-AI boundary, unchanged prices/ledger, role restrictions, mobile layout and accounting exports passed. Review: ${output}`);
}catch(error){if(page)await page.screenshot({path:`${output}/failure.png`,fullPage:true});throw error;}finally{await browser.close();await db.$disconnect();}
