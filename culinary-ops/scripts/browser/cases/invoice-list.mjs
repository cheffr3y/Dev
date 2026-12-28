import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Invoices list: vendor, date, number and totals come from what's saved, and what only the scan read is marked
// until it's confirmed. The drop area is a real file input, and an invoice can't be finished without a supplier.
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

  const scanned = await make("scanned");

  page = await open();
  const scan = await page.request.post(`${base}/api/invoice-ocr`, { data: { action: "draft", documentId: scanned.id, expectedRevision: 0, pages: [{ page: 1, text: [`REMIT TO: ${tag} PRODUCE`, `INVOICE NO ${tag}-88`, "INVOICE DATE 02/05/2026", "DUE DATE 03/05/2026", "FUEL SURCHARGE 7.00", "INVOICE TOTAL $107.00"].join("\n") }] } });
  assert.equal(scan.ok(), true, await scan.text());
  await page.goto(`${base}/invoices?q=${tag}`);
  const table = page.getByRole("table", { name: "Invoices", exact: true }), row = (name) => table.getByRole("row").filter({ hasText: `${tag}-${name}.png` });
  assert.deepEqual((await table.getByRole("columnheader").allInnerTexts()).map((text) => text.toLowerCase()), ["vendor", "invoice date", "invoice #", "invoice total", "food total", "status"]);
  const cells = async (name) => (await row(name).getByRole("cell").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  assert.deepEqual(await cells("done"), [`${tag} Produce ${tag}-done.png`, "Feb 3, 2026", `${tag}-77`, "—", "$123.45 Not confirmed", "Complete"]);
  assert.deepEqual(await cells("unread"), [`No vendor yet ${tag}-unread.png`, "—", "—", "—", "—", "Needs review No lines read yet"]);
  const guess = "From the scan", number = `${tag}-88`.toUpperCase();
  assert.deepEqual((await cells("scanned")).slice(0, 5), [`${tag} Produce ${tag}-scanned.png ${guess}`, `Feb 5, 2026 ${guess}`, `${number} ${guess}`, `$107.00 ${guess}`, "—"]);
  await page.screenshot({ path: "/tmp/invoice-list-desktop.png" });
  // The vendor on the saved lines counts for search and for the filter.
  await page.goto(`${base}/invoices?q=${encodeURIComponent(vendor.name)}`); await row("done").waitFor(); assert.equal(await row("unread").count(), 0);
  await page.goto(`${base}/invoices?vendor=${vendor.id}`); await row("done").waitFor(); await row("scanned").waitFor(); assert.equal(await table.getByRole("row").count(), 3, "a guessed vendor counts for the filter too");
  await page.goto(`${base}/invoices?q=${tag}-88`); await row("scanned").waitFor(); assert.equal(await table.getByRole("row").count(), 2);
  await page.goto(`${base}/invoices?vendor=${vendor.id}`);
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

  // Details read from the scan wait for a yes, never replace what's typed, and are recorded when the invoice is approved.
  await page.goto(`${base}/invoices?id=${scanned.id}`);
  const review = page.getByRole("region", { name: "Invoice purchase review", exact: true }), field = (name) => review.getByLabel(name, { exact: true });
  const guesses = review.getByRole("group", { name: "Details read from the scan", exact: true }), approve = review.getByRole("button", { name: /^Approve All Matched Lines/ });
  await guesses.getByText(`From the scan: supplier ${vendor.name} · invoice #${number} · total $107.00. Check these against the invoice.`, { exact: true }).waitFor();
  assert.deepEqual([await field("Invoice supplier").inputValue(), await field("Invoice number").inputValue(), await field("Invoice total ($)").inputValue()], ["", "", ""]);
  assert.equal(await field("Invoice date").inputValue(), "2026-02-05"); await review.getByText("From the scan. Check it.", { exact: true }).waitFor();
  assert.equal(await approve.isDisabled(), true, "a guessed supplier doesn't unlock approval");
  await page.screenshot({ path: "/tmp/invoice-scan-guesses.png" });
  await field("Invoice total ($)").fill("108"); await guesses.getByText(`From the scan: supplier ${vendor.name} · invoice #${number}. Check these against the invoice.`, { exact: true }).waitFor();
  await guesses.getByRole("button", { name: "Use these details", exact: true }).click(); await guesses.waitFor({ state: "detached" });
  assert.deepEqual([await field("Invoice supplier").inputValue(), await field("Invoice number").inputValue(), await field("Invoice total ($)").inputValue()], [vendor.id, number, "108"], "typed values are kept");
  await field("Invoice venue").selectOption(venue.id); await approve.click();
  await page.getByRole("heading", { name: "Invoice review complete", exact: true }).waitFor();
  const kept = await db.invoiceDocument.findUniqueOrThrow({ where: { id: scanned.id } });
  assert.deepEqual([kept.vendorId, kept.invoiceNumber, kept.invoiceDate.toISOString().slice(0, 10), kept.invoiceTotalCents, kept.reviewState], [vendor.id, number, "2026-02-05", 10800, "COMPLETE"]);
  await page.goto(`${base}/invoices?q=${tag}`);
  assert.deepEqual((await cells("scanned")).slice(0, 4), [`${tag} Produce ${tag}-scanned.png`, "Feb 5, 2026", number, "$108.00"], "confirmed values lose the mark");
  await db.invoiceDocument.update({ where: { id: scanned.id }, data: { reviewState: "IN_PROGRESS", vendorId: null, invoiceNumber: null, invoiceDate: null, invoiceTotalCents: null } });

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
  console.log("Invoice list columns, saved vendor search and filter, scan guesses, drop area, several files, supplier needed to finish, and phone checks passed.");
} catch (error) { await page?.screenshot({ path: "/tmp/invoice-list-failure.png" }); throw error; }
finally {
  // Saved invoice lines are kept by design, so the finished invoice and its vendor stay in the disposable database.
  const spare = { in: ids.slice(1) };
  await db.invoiceReviewDraft.deleteMany({ where: { documentId: spare } }); await db.invoiceOcrDecision.deleteMany({ where: { documentId: spare } }); await db.invoiceDocument.deleteMany({ where: { id: spare } });
  await browser.close(); await db.$disconnect();
}
