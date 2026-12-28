import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 1.8: rewritten for the invoice grid (the one-line-at-a-time review was removed in 1.6).
// Covers what the other invoice suites don't: local OCR of a photo and a two-page scanned PDF with a
// learned supplier name, no outside requests while reading, two tabs editing one draft, a lost draft
// save, and proxy-origin checks on invoice writes. Spreadsheet editing and approval live in invoice-workflow.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser(), output = "/tmp/local-invoice-review", errors = [], external = [];
await mkdir(output, { recursive: true });
let page;
try {
  const vendor = await db.vendor.create({ data: { name: "Local Invoice QA Supplier" } });
  const item = await db.item.create({ data: { name: "Garlic Peeled Local QA", unit: "lb", unitCost: 2, vendorId: vendor.id } });
  // Learned from an earlier invoice: this supplier's 77412 is this garlic.
  await db.invoiceItemAlias.create({ data: { vendorId: vendor.id, itemId: item.id, rawCode: "77412", normalizedOcrText: "SYS IMP PEELED GRLC", tokens: ["SYS", "IMP", "PEELED", "GRLC"], defaultUnit: "cs", defaultPackQty: 20, defaultPackUnit: "lb" } });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  page = await context.newPage(); page.setDefaultTimeout(60000); page.on("pageerror", error => errors.push(error.message));
  // Local OCR only: any request that leaves this app fails the check.
  await context.route("**/*", route => { const url = new URL(route.request().url()); if (["http:", "https:"].includes(url.protocol) && url.origin !== new URL(base).origin) { external.push(url.href); return route.abort(); } return route.continue(); });
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  async function upload(name, mimeType, buffer) {
    await page.goto(`${base}/invoices`); await page.getByRole("button", { name: "+ Add Invoices", exact: true }).click(); await page.getByLabel("Invoice vendor", { exact: true }).selectOption(vendor.id);
    await page.getByLabel("Invoice PDF or photo", { exact: true }).setInputFiles({ name, mimeType, buffer: Buffer.from(buffer) });
    await page.getByRole("button", { name: "Scan & review →", exact: true }).click(); await page.waitForURL(/\/invoices\?.*id=/);
    return new URL(page.url()).searchParams.get("id");
  }
  const draftSaved = target => target.getByLabel("Invoice draft status", { exact: true }).getByText("Draft saved to your account", { exact: true }).waitFor();
  const review = page.getByRole("region", { name: "Invoice purchase review", exact: true });
  const garlicRow = target => target.getByRole("table", { name: "Editable invoice lines" }).locator("tbody tr").filter({ has: target.locator('input[value="77412"]') }).first();

  // 1 · A phone photo of an invoice: read locally, matched by the learned name, pack read from "4/6LB".
  const canvas = createCanvas(2600, 500), ctx = canvas.getContext("2d");
  ctx.fillStyle = "white"; ctx.fillRect(0, 0, 2600, 500); ctx.fillStyle = "black"; ctx.font = "38px monospace";
  ctx.fillText("77412 SYS IMP PEELED GRLC 4/6LB 2 CS 72.00 144.00", 70, 150); ctx.fillText("FUEL SURCHARGE 5.00", 70, 250);
  const photo = canvas.toBuffer("image/png");
  const photoId = await upload("local-photo.png", "image/png", photo);
  const garlic = garlicRow(page);
  await garlic.waitFor({ timeout: 180000 });
  await garlic.getByText("Alias", { exact: true }).waitFor();
  assert.match(await garlic.getByLabel("Pack / unit size", { exact: true }).inputValue(), /24/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: `${output}/photo-mobile.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1100 });

  // 2 · Two tabs edit the same draft: this tab keeps its visible entry, then reloads the other tab's save.
  const total = garlic.getByLabel("Line total ($)", { exact: true });
  await total.fill("150"); await draftSaved(page);
  const secondContext = await browser.newContext({ storageState: await context.storageState(), viewport: { width: 1440, height: 1100 } }), second = await secondContext.newPage();
  await second.goto(page.url()); const secondTotal = garlicRow(second).getByLabel("Line total ($)", { exact: true });
  await secondTotal.waitFor({ timeout: 60000 }); assert.equal(await secondTotal.inputValue(), "150");
  await secondTotal.fill("151"); await draftSaved(second);
  await total.fill("152");
  await page.getByLabel("Invoice draft status", { exact: true }).getByRole("alert").filter({ hasText: "another tab" }).waitFor();
  assert.equal(await total.inputValue(), "152", "this tab's entry stays visible");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Reload saved draft", exact: true }).click();
  await garlic.waitFor({ timeout: 60000 }); assert.equal(await total.inputValue(), "151");
  await secondContext.close();

  // 3 · A draft save whose answer is lost: the next edit still saves, and nothing is approved.
  await page.route("**/api/invoice-review-draft", async route => { await route.fetch(); await route.abort(); }, { times: 1 });
  await total.fill("153"); await page.getByRole("button", { name: "Retry draft save", exact: true }).waitFor();
  await total.fill("154"); await draftSaved(page);
  await page.reload(); await garlic.waitFor({ timeout: 60000 }); assert.equal(await total.inputValue(), "154");
  assert.equal(await db.invoicePurchaseLine.count({ where: { invoiceDocumentId: photoId } }), 0);
  assert.equal((await db.item.findUniqueOrThrow({ where: { id: item.id } })).unitCost, 2, "a draft never changes the catalog price");

  // 4 · A scanned PDF: both pages are read locally.
  const scanned = await PDFDocument.create(), image = await scanned.embedPng(photo);
  for (let i = 0; i < 2; i++) scanned.addPage([1000, 400]).drawImage(image, { x: 0, y: 100, width: 1000, height: 200 });
  const scannedId = await upload("local-scanned.pdf", "application/pdf", await scanned.save());
  await garlicRow(page).waitFor({ timeout: 180000 });
  const draft = (await db.invoiceDocument.findUniqueOrThrow({ where: { id: scannedId } })).ocrDraft;
  assert.deepEqual([...new Set(draft.lines.filter(line => line.rawCode === "77412").map(line => line.page))].sort(), [1, 2], "both scanned pages were read");
  await page.getByLabel("Invoice source page", { exact: true }).selectOption("2");
  await page.getByRole("region", { name: "Invoice source document", exact: true }).getByLabel(/local-scanned.pdf, page 2/).waitFor();

  // 5 · Behind a TLS-terminating proxy, same-site writes reach validation and cross-site writes stay blocked.
  const emptyUpload = await page.request.post(`${base}/api/invoices`, { multipart: { file: { name: "manual-entry.png", mimeType: "image/png", buffer: Buffer.concat([photo, Buffer.from("manual-entry")]) } } });
  assert.equal(emptyUpload.status(), 200); const emptyId = (await emptyUpload.json()).id;
  const proxyHeaders = { origin: "https://mise-proxy.example.test", "x-forwarded-host": "mise-proxy.example.test", "x-forwarded-proto": "https" };
  const emptyDraft = await page.request.post(`${base}/api/invoice-ocr`, { headers: proxyHeaders, data: { action: "draft", documentId: emptyId, expectedRevision: 0, pages: [{ page: 1, text: "INVOICE TOTAL $100.00" }] } });
  assert.equal(emptyDraft.status(), 200);
  for (const endpoint of ["invoice-ocr", "invoice-review-draft", "invoice-review-complete", "ingredient-measurements"]) {
    const forwarded = await page.request.post(`${base}/api/${endpoint}`, { headers: proxyHeaders, data: {} });
    assert.equal(forwarded.status(), 400, `${endpoint}: same-site proxy requests reach input validation`);
    const crossSite = await page.request.post(`${base}/api/${endpoint}`, { headers: { ...proxyHeaders, origin: "https://attacker.example.test" }, data: {} });
    assert.equal(crossSite.status(), 403, `${endpoint}: cross-site writes stay blocked`);
  }
  await page.goto(`${base}/invoices?id=${emptyId}`);
  await review.getByText("No active lines. Add a line or show ignored rows to restore one.", { exact: true }).waitFor();

  assert.deepEqual(external, [], "no request left the app");
  assert.deepEqual(errors, []);
  console.log(`Local photo and two-page scanned-PDF OCR with a learned supplier name, no outside requests, two-tab draft conflict, lost-save recovery, unchanged catalog price, proxy-origin checks and mobile layout passed. Review: ${output}`);
} catch (error) { if (page) await page.screenshot({ path: `${output}/failure.png`, fullPage: true }); throw error; } finally { await browser.close(); await db.$disconnect(); }
