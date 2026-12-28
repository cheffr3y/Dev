import test, {before,after} from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma";
import { parseInvoiceText } from "./invoice-parser";
import { saveInvoiceBatch } from "./invoice-batch-data";
import { completeInvoiceReview } from "./complete-review";

const url=new URL(process.env.DATABASE_URL??"postgresql://invalid");
if(process.env.PREP_DISPOSABLE_DB!=="1"||url.hostname!=="127.0.0.1"||url.pathname!=="/prep_workflow_test")throw new Error("Disposable database required.");
let admin:string,staff:string,vendorId:string,venueId:string,itemId:string;
before(async()=>{
  admin=(await prisma.user.findFirstOrThrow({where:{role:"ADMIN"}})).id;
  staff=(await prisma.user.findFirstOrThrow({where:{role:"STAFF"}})).id;
  vendorId=(await prisma.vendor.create({data:{name:"Batch invoice test supplier"}})).id;
  venueId=(await prisma.venue.create({data:{name:"Batch invoice test kitchen",code:"BATCH"}})).id;
  itemId=(await prisma.item.create({data:{name:"Batch rolls",unit:"oz",unitCost:.1,vendorId}})).id;
});
after(()=>prisma.$disconnect());
async function fixture() {
  const id=randomUUID(),draft=parseInvoiceText([{page:1,text:"1 CS 104028 DIAMOND ROLL 52.44 52.44\n105/1.3OZ PK\nFUEL SURCHARGE 7.00"}]);
  await prisma.invoiceDocument.create({data:{id,fileHash:id,filename:"batch.pdf",mime:"application/pdf",data:new Uint8Array([1]),preview:new Uint8Array([1]),originalBytes:1,storedBytes:1,pages:1,createdBy:admin,vendorId,ocrDraft:draft,ocrRevision:1}});
  const line={id:randomUUID(),invoiceDocumentId:id,revision:null,itemId,vendorId,venueId,invoiceDate:"2026-11-02",description:"DIAMOND ROLL",rawCode:"104028",ocrLineKey:draft.lines[0].key,ocrReviewed:true,remember:true,quantity:1,purchaseUnit:"cs",packQty:136.5,packUnit:"oz",amount:"52.44",countsAsFood:true};
  return {operationId:randomUUID(),documentId:id,expectedLineRevision:0,lines:[line],ignoredKeys:[draft.lines[1].key],commit:true,expenseId:randomUUID(),expenseRevision:null};
}

test("batch saves purchases, learned packs, ignored rows, spending and completion atomically; retry is idempotent",async()=>{
  const batch=await fixture();
  const result=await saveInvoiceBatch(prisma,admin,batch);
  assert.deepEqual(await saveInvoiceBatch(prisma,admin,batch),result);
  assert.equal(await prisma.invoicePurchaseLine.count({where:{invoiceDocumentId:batch.documentId}}),1);
  const expense=await prisma.operatingFoodExpense.findUniqueOrThrow({where:{invoiceDocumentId:batch.documentId}});
  assert.equal(expense.amountCents,5244);assert.equal(expense.invoiceLineRevision,1);
  const doc=await prisma.invoiceDocument.findUniqueOrThrow({where:{id:batch.documentId}});
  assert.equal(doc.reviewState,"COMPLETE");assert.equal(doc.reviewedCandidateCount,2);
  const alias=await prisma.invoiceItemAlias.findFirstOrThrow({where:{vendorId,rawCode:"104028"}});
  assert.equal(alias.defaultPackQty,136.5);assert.equal(alias.hitCount,1);
});

test("a later invalid line rolls back earlier purchases, learned aliases, prices and ignored decisions",async()=>{
  const batch=await fixture(),before=(await prisma.item.findUniqueOrThrow({where:{id:itemId}})).unitCost;
  batch.lines.push({...batch.lines[0],id:randomUUID(),ocrLineKey:"",itemId:"missing-item",description:"Invalid ingredient",rawCode:"invalid"});
  await assert.rejects(saveInvoiceBatch(prisma,admin,batch),/existing/);
  assert.equal(await prisma.invoicePurchaseLine.count({where:{invoiceDocumentId:batch.documentId}}),0);
  assert.equal(await prisma.invoiceOcrDecision.count({where:{documentId:batch.documentId}}),0);
  assert.equal(await prisma.operatingFoodExpense.count({where:{invoiceDocumentId:batch.documentId}}),0);
  assert.equal((await prisma.item.findUniqueOrThrow({where:{id:itemId}})).unitCost,before);
  assert.equal(await prisma.invoiceLearningEvent.count({where:{id:batch.operationId}}),0);
});

test("staff and stale invoice revisions cannot approve a batch",async()=>{
  const batch=await fixture();
  await assert.rejects(saveInvoiceBatch(prisma,staff,batch),/Manager/);
  await assert.rejects(saveInvoiceBatch(prisma,admin,{...batch,expectedLineRevision:1}),/changed/);
  assert.equal(await prisma.invoicePurchaseLine.count({where:{invoiceDocumentId:batch.documentId}}),0);
});

test("finishing needs a supplier: an all-ignored invoice takes the chosen one, and saved lines supply their own",async()=>{
  const ignored=await fixture();await prisma.invoiceDocument.update({where:{id:ignored.documentId},data:{vendorId:null}});
  const batch={...ignored,lines:[],ignoredKeys:[ignored.lines[0].ocrLineKey,...ignored.ignoredKeys]};
  const get=(id:string)=>prisma.invoiceDocument.findUniqueOrThrow({where:{id}});
  for(const chosen of [undefined,null,"no-such-vendor"]) await assert.rejects(saveInvoiceBatch(prisma,admin,{...batch,vendorId:chosen}),/Choose the supplier/);
  assert.equal((await get(batch.documentId)).reviewState,"NEEDS_REVIEW");
  assert.equal(await prisma.invoiceOcrDecision.count({where:{documentId:batch.documentId}}),0,"a refused finish saves nothing");
  // Saving without finishing never needed a supplier.
  await saveInvoiceBatch(prisma,admin,{...batch,commit:false});assert.equal((await get(batch.documentId)).vendorId,null);
  await saveInvoiceBatch(prisma,admin,{...batch,operationId:randomUUID(),vendorId});
  const finished=await get(batch.documentId);assert.equal(finished.reviewState,"COMPLETE");assert.equal(finished.vendorId,vendorId);

  const lined=await fixture(),other=(await prisma.vendor.create({data:{name:"Not this supplier"}})).id;
  await prisma.invoiceDocument.update({where:{id:lined.documentId},data:{vendorId:null}});
  await saveInvoiceBatch(prisma,admin,{...lined,vendorId:other});
  assert.equal((await get(lined.documentId)).vendorId,vendorId,"the saved lines' supplier is the invoice's supplier");
});

test("the separate finish step needs a supplier too, and leaves finished invoices alone",async()=>{
  const {lines,ignoredKeys,...batch}=await fixture();await prisma.invoiceDocument.update({where:{id:batch.documentId},data:{vendorId:null}});
  await saveInvoiceBatch(prisma,admin,{...batch,lines:[],ignoredKeys:[lines[0].ocrLineKey,...ignoredKeys],commit:false});
  const get=()=>prisma.invoiceDocument.findUniqueOrThrow({where:{id:batch.documentId}}),finish=async(chosen?:string)=>{const doc=await get();return completeInvoiceReview(prisma,admin,doc.id,doc.lineRevision,doc.ocrRevision,{vendorId:chosen});};
  assert.equal((await get()).reviewState,"READY");
  await assert.rejects(finish(),/Choose the supplier/);assert.equal((await get()).reviewState,"READY");
  await finish(vendorId);assert.equal((await get()).vendorId,vendorId);assert.equal((await get()).reviewState,"COMPLETE");
  await prisma.invoiceDocument.update({where:{id:batch.documentId},data:{vendorId:null}});
  assert.deepEqual(await finish(),{ok:true});assert.equal((await get()).vendorId,null);
});

test("approving records the confirmed number, date and total; a blank keeps what's recorded",async()=>{
  const batch=await fixture(),get=(id:string)=>prisma.invoiceDocument.findUniqueOrThrow({where:{id}});
  const details={invoiceNumber:" bt-100 ",invoiceDate:"2026-11-02",invoiceTotal:"59.44"};
  await assert.rejects(saveInvoiceBatch(prisma,admin,{...batch,...details,invoiceTotal:"59.445"}),/two decimal places/);
  assert.equal(await prisma.invoicePurchaseLine.count({where:{invoiceDocumentId:batch.documentId}}),0,"a refused total saves nothing");
  await saveInvoiceBatch(prisma,admin,{...batch,...details});
  const doc=await get(batch.documentId);
  assert.deepEqual([doc.invoiceNumber,doc.invoiceDate?.toISOString().slice(0,10),doc.invoiceTotalCents,doc.reviewState],["bt-100","2026-11-02",5944,"COMPLETE"]);
  const expense=await prisma.operatingFoodExpense.findUniqueOrThrow({where:{invoiceDocumentId:doc.id}});
  assert.equal(expense.amountCents,5244,"spending stays the food lines, not the invoice total");assert.equal(expense.description,"bt-100");

  // The same supplier and number on a second upload is caught, whatever its capitals.
  const copy=await fixture();
  await assert.rejects(saveInvoiceBatch(prisma,admin,{...copy,...details,invoiceNumber:"BT-100"}),/Invoice #BT-100 from this supplier is already in food spending on another upload/);
  assert.equal((await get(copy.documentId)).invoiceNumber,null);assert.equal(await prisma.invoicePurchaseLine.count({where:{invoiceDocumentId:copy.documentId}}),0);
  await saveInvoiceBatch(prisma,admin,{...copy,operationId:randomUUID(),...details,invoiceNumber:"BT-101"});

  // Approving again can correct the number; saving part of an invoice can't, because spending stays under the old one.
  const again={...batch,expectedLineRevision:doc.lineRevision,expenseRevision:expense.revision,lines:[],ignoredKeys:[]};
  await assert.rejects(saveInvoiceBatch(prisma,admin,{...again,operationId:randomUUID(),commit:false,invoiceNumber:"BT-102"}),/already confirmed under this invoice's number/);
  await saveInvoiceBatch(prisma,admin,{...again,operationId:randomUUID(),invoiceNumber:"BT-102",invoiceTotal:"",invoiceDate:null});
  const corrected=await get(doc.id);assert.deepEqual([corrected.invoiceNumber,corrected.invoiceTotalCents,corrected.invoiceDate?.toISOString().slice(0,10)],["BT-102",5944,"2026-11-02"]);
  assert.match((await prisma.operatingFoodExpense.findUniqueOrThrow({where:{invoiceDocumentId:doc.id}})).invoiceReferenceKey??"",/BT-102/);
});
