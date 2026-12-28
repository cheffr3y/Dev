import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { launchBrowser, browserBaseUrl } from "../harness.mjs";

// Roadmap 1.6: a missing ingredient can be created and matched without leaving invoice review.
const db = new PrismaClient(), base = browserBaseUrl(), browser = await launchBrowser();
const tag = Date.now();
try {
  const vendor = await db.vendor.create({ data: { name: `Quick Create Supplier ${tag}` } });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1100 } });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(60000); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`${base}/login`); await page.getByLabel("Email").fill("admin@local.test"); await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await page.waitForURL(`${base}/`);

  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Courier), sheet = pdf.addPage([1000, 600]);
  ["INVOICE DATE 11/02/2026", "SHIP TO: Clipboard Kitchen", "QUANTITY ITEM DESCRIPTION PRICE EXTENDED PRICE",
    `1 CS 1 CS QC${tag % 1000} SMOKED SPANISH PAPRIKA 24.00 CS 24.00`, "1/5 LB CS", "TOTAL $24.00 USD"].forEach((text, index) => sheet.drawText(text, { x: 25, y: 560 - index * 35, size: 14, font }));
  await page.goto(`${base}/invoices`); await page.getByRole("button", { name: "+ Add Invoices", exact: true }).click(); await page.getByLabel("Invoice vendor", { exact: true }).selectOption(vendor.id);
  await page.getByLabel("Invoice PDF or photo", { exact: true }).setInputFiles({ name: "quick-create.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await page.getByRole("button", { name: "Scan & review →", exact: true }).click(); await page.waitForURL(/\/invoices\?.*id=/);
  const review = page.getByRole("region", { name: "Invoice purchase review", exact: true });
  const row = review.locator("tbody tr").filter({ hasText: "" }).filter({ has: page.locator(`input[value="QC${tag % 1000}"]`) });
  await row.waitFor({ timeout: 180000 }); // in-browser OCR

  // A dropped response is retried with the same operation, so only one ingredient is created.
  await row.getByText("+ New ingredient", { exact: true }).click();
  await row.getByLabel(/^New ingredient name for/).fill(`Paprika, Smoked ${tag}`);
  await row.getByLabel(/^New ingredient cost unit for/).fill("lb");
  await page.route("**/api/invoice-ocr", async route => { if (route.request().method() === "POST") { await route.fetch(); await route.abort(); } else await route.continue(); }, { times: 1 });
  await row.getByRole("button", { name: "Create & match", exact: true }).click();
  await row.getByRole("alert").waitFor();
  await row.getByRole("button", { name: "Create & match", exact: true }).click();
  await review.getByRole("status").filter({ hasText: `Created Paprika, Smoked ${tag}` }).waitFor();
  const created = await db.item.findMany({ where: { name: `Paprika, Smoked ${tag}` } });
  assert.equal(created.length, 1, "A retried create makes exactly one ingredient");
  assert.equal(created[0].vendorId, vendor.id); assert.equal(created[0].unit, "lb"); assert.equal(created[0].sku, `QC${tag % 1000}`);
  assert.equal(await row.getByRole("combobox").inputValue(), `Paprika, Smoked ${tag}`, "The new ingredient is matched to its line");
  assert.equal(await row.getByText("+ New ingredient", { exact: true }).count(), 0, "Matched lines no longer offer quick-create");

  // A line added by hand can create its ingredient too.
  await review.getByRole("button", { name: "+ Add Line", exact: true }).click();
  const manual = review.locator('tr[data-row-key^="manual-"]');
  await manual.getByLabel("OCR description", { exact: true }).fill(`Saffron threads ${tag}`);
  await manual.getByText("+ New ingredient", { exact: true }).click();
  assert.equal(await manual.getByLabel(/^New ingredient name for/).inputValue(), `Saffron threads ${tag}`, "Name defaults to the line description");
  await manual.getByLabel(/^New ingredient cost unit for/).fill("g");
  await manual.getByRole("button", { name: "Create & match", exact: true }).click();
  await review.getByRole("status").filter({ hasText: `Created Saffron threads ${tag}` }).waitFor();
  assert.equal(await db.item.count({ where: { name: `Saffron threads ${tag}`, vendorId: vendor.id, unit: "g" } }), 1);
  assert.deepEqual(errors, []);
  console.log("Quick-create makes one ingredient per line (even after a dropped response), matches it in place, and works for typed-in lines.");
} finally { await browser.close(); await db.$disconnect(); }
