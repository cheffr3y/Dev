import test, { after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db/prisma";
import { clearRetiredRecords, countRetiredRecords, loadRetiredRecords, RetiredRecordsChanged, retiredRecordsCsv } from "./retired-records";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

test("old Inventory and Order Guide rows export, refuse a stale clear, then clear and free the ingredient", async () => {
  // Keep whatever the shared fixtures hold, so the browser suites that follow see them again.
  const saved = { inventory: await prisma.inventoryItem.findMany(), guides: await prisma.orderGuide.findMany(), lines: await prisma.orderGuideLine.findMany() };
  const venue = await prisma.venue.create({ data: { id: "retired-venue", name: "Retired Test Kitchen", code: "RETIRE" } });
  const item = await prisma.item.create({ data: { id: "retired-item", name: "Retired test flour", unit: "lb", unitCost: 1, category: "Dry goods" } });
  const other = await prisma.item.create({ data: { id: "retired-other", name: "Retired test salt", unit: "lb", unitCost: 1, category: "Dry goods" } });
  await prisma.inventoryItem.create({ data: { venueId: venue.id, itemId: item.id, quantity: 5, par: 2, unit: "lb" } });
  await prisma.orderGuide.create({ data: { name: "Retired guide", venueId: venue.id, lines: { create: [{ itemId: item.id, par: 16, unit: "oz" }, { itemId: other.id, par: 1, unit: "lb", sortOrder: 1 }] } } });
  await prisma.orderGuide.create({ data: { name: "Empty retired guide", venueId: venue.id } });
  try {
    const counts = await countRetiredRecords(prisma);
    assert.equal(counts.total, saved.inventory.length + saved.guides.length + saved.lines.length + 5);

    const rows = await loadRetiredRecords(prisma);
    const mine = rows.filter((row) => row.venue === "Retired Test Kitchen");
    assert.deepEqual(mine.map((row) => [row.record, row.guide, row.ingredient, row.par]).sort(), [
      ["Inventory", "", "Retired test flour", 2],
      ["Order guide (no lines)", "Empty retired guide", "", null],
      ["Order guide line", "Retired guide", "Retired test flour", 16],
      ["Order guide line", "Retired guide", "Retired test salt", 1],
    ].sort());
    assert.match(retiredRecordsCsv(rows), /"Order guide line","Retired Test Kitchen","Retired guide","","Retired test flour","","16","oz","0"/);

    // Counts that no longer match what was exported: nothing is deleted.
    await assert.rejects(clearRetiredRecords(prisma, { ...counts, lines: counts.lines - 1 }), RetiredRecordsChanged);
    assert.deepEqual(await countRetiredRecords(prisma), counts);

    assert.deepEqual(await clearRetiredRecords(prisma, counts), { inventory: counts.inventory, guides: counts.guides, lines: counts.lines });
    assert.equal((await countRetiredRecords(prisma)).total, 0);
    // The ingredient itself is untouched and no longer held by old rows.
    const freed = await prisma.item.findUniqueOrThrow({ where: { id: item.id }, select: { _count: { select: { inventoryItems: true, orderGuideLines: true } } } });
    assert.deepEqual(freed._count, { inventoryItems: 0, orderGuideLines: 0 });
    await prisma.item.delete({ where: { id: other.id } });
  } finally {
    await prisma.orderGuideLine.deleteMany({});
    await prisma.orderGuide.deleteMany({});
    await prisma.inventoryItem.deleteMany({});
    await prisma.item.deleteMany({ where: { id: { in: ["retired-item", "retired-other"] } } });
    await prisma.venue.deleteMany({ where: { id: "retired-venue" } });
    await prisma.inventoryItem.createMany({ data: saved.inventory });
    await prisma.orderGuide.createMany({ data: saved.guides });
    await prisma.orderGuideLine.createMany({ data: saved.lines });
  }
});
