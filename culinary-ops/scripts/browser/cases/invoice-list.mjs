import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Invoices list: vendor, date, number and food total come from what's saved. The drop area is a real file
// input, and an invoice can't be finished without a supplier.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const tag = `Inv${String(Date.now()).slice(-6)}`, errors = [], ids = [];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const open = async (viewport = { width: 1440, height: 900 }) => {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.setDefaultTimeout(15000); page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("manager@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);
  return page;
};
const user = await db.user.findFirstOrThrow({ where: { email: "manager@local.test" } }), venue = await db.venue.findFirstOrThrow({ orderBy: { name: "asc" } });
const make = async (name, data = {}) => { const row = await db.invoiceDocument.create({ data: { fileHash: `${tag}-${name}`, filename: `${tag}-${name}.png`, mime: "image/png", data: png, preview: png, originalBytes: png.length, storedBytes: png.length, pages: 1, createdBy: user.id, ...data } }); ids.push(row.id); return row; };
let page, vendor;
try {
  vendor = await db.vendor.create({ data: { name: `${tag} Produce` } });
  const line = (id, amountCents, countsAsFood = true) => ({ id: `${tag}-${id}`, vendorId: vendor.id, venueId: venue.id, invoiceDate: new Date("2026-02-03T00:00:00Z"), description: "Made-up line", quantity: 1, purchaseUnit: "cs", packQty: 1, packUnit: "each", amountCents, countsAsFood, createdBy: user.id });
  const done = await make("done", { invoiceNumber: `${tag}-77`, reviewState: "COMPLETE", purchaseLines: { create: [line("a", 12345), line("b", 900, false)] } });
  await make("unread");
  const candidate = { key: "p1-l1-x", page: 1, lineNumber: 1, rawText: "FUEL 7.00", rawCode: null, rawDescription: "FUEL", quantity: 1, unit: "", unitPrice: 7, extendedPrice: 7, packQty: null, packUnit: "", warnings: [] };
  const ready = await make("ready", { reviewState: "READY", candidateLineCount: 1, reviewedCandidateCount: 1, ocrRevision: 1, ocrDraft: { version: 1, pages: [{ page: 1, text: "FUEL 7.00" }], lines: [candidate] }, ocrDecisions: { create: { lineKey: candidate.key, actorId: user.id, facts: { action: "remove" } } } });

  page = await open();
  await page.goto(`${base}/invoices?q=${tag}`);
  const table = page.getByRole("table", { name: "Invoices", exact: true }), row = (name) => table.getByRole("row").filter({ hasText: `${tag}-${name}.png` });
  assert.deepEqual((await table.getByRole("columnheader").allInnerTexts()).map((text) => text.toLowerCase()), ["vendor", "invoice date", "invoice #", "food total", "status"]);
  const cells = async (name) => (await row(name).getByRole("cell").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  assert.deepEqual(await cells("done"), [`${tag} Produce ${tag}-done.png`, "Feb 3, 2026", `${tag}-77`, "$123.45 Not confirmed", "Complete"]);
  assert.deepEqual(await cells("unread"), [`No vendor yet ${tag}-unread.png`, "—", "—", "—", "Needs review No lines read yet"]);
  await page.screenshot({ path: "/tmp/invoice-list-desktop.png" });
  // The vendor on the saved lines counts for search and for the filter.
  await page.goto(`${base}/invoices?q=${encodeURIComponent(vendor.name)}`); await row("done").waitFor(); assert.equal(await row("unread").count(), 0);
  await page.goto(`${base}/invoices?vendor=${vendor.id}`); await row("done").waitFor(); assert.equal(await table.getByRole("row").count(), 2);
  await row("done").getByRole("link").click(); await page.waitForURL((url) => url.searchParams.get("id") === done.id);
  await page.getByText(`${vendor.name} · Invoice #${tag}-77`, { exact: true }).waitFor();

  // Finishing without a supplier is refused on the page and on the server.
  await page.goto(`${base}/invoices?id=${ready.id}`);
  const summary = page.getByLabel("Invoice completion summary", { exact: true }), supplier = page.getByLabel("Invoice supplier", { exact: true });
  await page.getByText("No active lines. Add a line or show ignored rows to restore one.", { exact: true }).waitFor();
  await summary.getByRole("button", { name: "Finish invoice review", exact: true }).click();
  await summary.getByRole("alert").filter({ hasText: "Choose the supplier below" }).waitFor();
  assert.equal(await supplier.evaluate((element) => element === document.activeElement), true);
  const refused = await page.request.post(`${base}/api/invoice-review-complete`, { data: { id: ready.id, lineRevision: 0, ocrRevision: 1 } });
  assert.equal(refused.status(), 400); assert.match((await refused.json()).error, /Choose the supplier/);
  assert.equal((await db.invoiceDocument.findUniqueOrThrow({ where: { id: ready.id } })).reviewState, "READY");
  await supplier.selectOption(vendor.id);
  await summary.getByRole("button", { name: "Finish invoice review", exact: true }).click();
  await summary.getByRole("heading", { name: "Invoice review complete", exact: true }).waitFor();
  const finished = await db.invoiceDocument.findUniqueOrThrow({ where: { id: ready.id } }); assert.equal(finished.reviewState, "COMPLETE"); assert.equal(finished.vendorId, vendor.id);

  // Drop area: highlights only for files, opens the file picker by click and keyboard, and adds up several files.
  await page.goto(`${base}/invoices`); await page.getByRole("button", { name: "+ Add Invoices", exact: true }).click();
  const form = page.getByRole("form", { name: "Add invoices", exact: true }), input = page.getByLabel("Invoice PDF or photo", { exact: true });
  const drag = (type, names) => form.evaluate((element, { type, names }) => {
    const data = new DataTransfer();
    if (names) for (const name of names) data.items.add(new File(["not a real invoice"], name, { type: "application/pdf" })); else data.setData("text/plain", "words");
    element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, { type, names });
  await form.getByText("Drop PDFs or photos here, or choose files", { exact: true }).waitFor();
  await page.screenshot({ path: "/tmp/invoice-drop.png" });
  await drag("dragover"); assert.equal(await form.getByText("Let go to start scanning").count(), 0, "dragged text is not a file");
  await drag("dragover", [`${tag}-x.pdf`]); await form.getByText("Let go to start scanning", { exact: true }).waitFor(); await page.screenshot({ path: "/tmp/invoice-drop-over.png" });
  await drag("dragleave", [`${tag}-x.pdf`]); await form.getByText("Let go to start scanning", { exact: true }).waitFor({ state: "detached" });
  let chooser = page.waitForEvent("filechooser"); await input.click(); assert.equal((await chooser).isMultiple(), true);
  chooser = page.waitForEvent("filechooser"); await input.focus(); await page.keyboard.press("Enter"); await chooser;
  await form.getByRole("button", { name: "Scan & review →", exact: true }).click(); await form.getByRole("alert").filter({ hasText: "Choose a PDF or photo first." }).waitFor();
  const fake = (name) => ({ name: `${tag}-${name}.pdf`, mimeType: "application/pdf", buffer: Buffer.from("not a real invoice") });
  await input.setInputFiles([fake("one"), fake("two")]); await form.getByText("2 files ready", { exact: true }).waitFor(); await form.getByText(`${tag}-two.pdf`, { exact: true }).waitFor();
  assert.equal(await form.getByRole("alert").count(), 0);
  await drag("drop", [`${tag}-three.pdf`]);
  const queue = page.getByRole("list", { name: "File queue", exact: true });
  await queue.getByRole("alert").nth(2).waitFor();
  for (const name of ["one", "two", "three"]) assert.equal(await queue.getByText(`${tag}-${name}.pdf`, { exact: true }).count(), 1, `${name} joined the queue`);
  await page.getByRole("button", { name: "+ Add Invoices", exact: true }).click(); await form.getByText("Drop PDFs or photos here, or choose files", { exact: true }).waitFor();

  const phone = await open({ width: 390, height: 844 });
  await phone.goto(`${base}/invoices?q=${tag}`); await phone.getByRole("cell", { name: /^Food total/ }).first().getByText("Food total", { exact: true }).waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "the phone list never scrolls sideways");
  await phone.getByRole("table", { name: "Invoices", exact: true }).scrollIntoViewIfNeeded(); await phone.screenshot({ path: "/tmp/invoice-list-phone.png", fullPage: true });
  assert.deepEqual(errors, []);
  console.log("Invoice list columns, saved vendor search and filter, drop area, several files, supplier needed to finish, and phone checks passed.");
} catch (error) { await page?.screenshot({ path: "/tmp/invoice-list-failure.png" }); throw error; }
finally {
  // Saved invoice lines are kept by design, so the finished invoice and its vendor stay in the disposable database.
  const spare = { in: ids.slice(1) };
  await db.invoiceReviewDraft.deleteMany({ where: { documentId: spare } }); await db.invoiceOcrDecision.deleteMany({ where: { documentId: spare } }); await db.invoiceDocument.deleteMany({ where: { id: spare } });
  await browser.close(); await db.$disconnect();
}
