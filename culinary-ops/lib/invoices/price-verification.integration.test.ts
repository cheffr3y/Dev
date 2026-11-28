import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../db/prisma";
import { saveInvoicePurchase } from "./invoice-purchases-data";
import { measurementVersion } from "../ingredients/measurements";

const url = new URL(process.env.DATABASE_URL || "postgresql://invalid");
assert.equal(process.env.PREP_DISPOSABLE_DB, "1"); assert.equal(url.hostname, "127.0.0.1"); assert.equal(url.pathname, "/prep_workflow_test");

// Roadmap 3.5: an approved same-price purchase verifies the price, so its age reflects the newest purchase.
test("a same-price invoice refreshes price age to its invoice date; older invoices never move it back", async () => {
  const actor = randomUUID(), vendorId = randomUUID(), venueId = randomUUID();
  await prisma.user.create({ data: { id: actor, email: `${actor}@verify.test`, name: "Price verifier", passwordHash: "unused", role: "ADMIN" } });
  await prisma.vendor.create({ data: { id: vendorId, name: `Verify dairy ${actor}` } });
  await prisma.venue.create({ data: { id: venueId, name: `Verify kitchen ${actor}`, code: venueId } });
  const butter = await prisma.item.create({ data: { name: `Verify butter ${actor}`, unit: "lb", unitCost: 4, priceUpdatedAt: new Date("2026-06-01T00:00:00Z"), vendorId } });
  async function buy(invoiceDate: string, amount: string) {
    const documentId = randomUUID();
    await prisma.invoiceDocument.create({ data: { id: documentId, fileHash: documentId, filename: `${invoiceDate}.pdf`, mime: "application/pdf", data: Buffer.from("x"), preview: Buffer.from("x"), pages: 1, originalBytes: 1, storedBytes: 1, createdBy: actor, vendorId } });
    const item = await prisma.item.findUniqueOrThrow({ where: { id: butter.id } });
    const result = await saveInvoicePurchase(prisma, actor, { id: randomUUID(), invoiceDocumentId: documentId, revision: null, itemId: butter.id, vendorId, venueId, invoiceDate,
      description: "Butter case", amount, quantity: 1, purchaseUnit: "case", packQty: 10, packUnit: "lb", countsAsFood: true, expectedMeasurementVersion: measurementVersion(item) });
    assert.ok(result.ok, JSON.stringify(result));
    return prisma.item.findUniqueOrThrow({ where: { id: butter.id } });
  }
  let item = await buy("2026-11-01", "40");
  assert.equal(item.unitCost, 4, "Same price");
  assert.equal(item.priceUpdatedAt?.toISOString().slice(0, 10), "2026-11-01", "Verified by the November purchase");
  item = await buy("2026-10-01", "40");
  assert.equal(item.priceUpdatedAt?.toISOString().slice(0, 10), "2026-11-01", "An older invoice never makes the price look older");
  item = await buy("2026-11-20", "50");
  assert.equal(item.unitCost, 5);
  assert.equal(item.priceUpdatedAt?.toISOString().slice(0, 10), "2026-11-20", "A change is dated to its invoice");
});
