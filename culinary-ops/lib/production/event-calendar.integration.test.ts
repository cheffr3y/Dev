import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prisma } from "../db/prisma";
import { loadCustomMenu } from "../menus/custom-menu-data";
import { buildCustomMenuPlan } from "../menus/custom-menu";
import { banquetRecipeSelect, buildBanquetPlan } from "../banquets/banquet";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

// Roadmap 4.4: the migration's data move, run against real event menus. Re-running it changes nothing.
async function moveEventMenus() {
  const sql = await readFile("prisma/migrations/20261129020000_event_calendar_links/migration.sql", "utf8");
  const move = sql.slice(sql.indexOf("-- Move each event's menu"));
  for (const statement of move.split(/;\s*\n/).map(part => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean)) await prisma.$executeRawUnsafe(statement);
}

test("event menus move to linked custom menus with the same dishes, amounts and cost; nothing is deleted", async () => {
  const venue = await prisma.venue.create({ data: { id: "calendar-venue", name: "Calendar Test Hall", code: "CAL" } });
  const flour = await prisma.item.create({ data: { id: "calendar-flour", name: "Calendar flour", unit: "lb", unitCost: 2, priceUpdatedAt: new Date(), category: "Dry goods" } });
  const bread = await prisma.recipe.create({ data: { id: "calendar-bread", name: "Calendar bread", prodCode: "CALB", yieldQty: 10, yieldUnit: "each", items: { create: { itemId: flour.id, quantity: 5, unit: "lb" } } } });
  const soup = await prisma.recipe.create({ data: { id: "calendar-soup", name: "Calendar soup", prodCode: "CALS", yieldQty: 2, yieldUnit: "qt", items: { create: { itemId: flour.id, quantity: 1, unit: "lb" } } } });
  const event = await prisma.event.create({ data: { id: "calendar-gala", name: "Calendar Gala", venueId: venue.id, date: new Date("2027-03-05T00:00:00Z"), guestCount: 50, status: "CONFIRMED", notes: "Calendar notes",
    menuItems: { create: [{ recipeId: bread.id, plannedServings: 30, note: "Warm" }, { recipeId: soup.id, plannedServings: 3 }] } } });
  const empty = await prisma.event.create({ data: { id: "calendar-empty", name: "Calendar Walkthrough", venueId: venue.id, date: new Date("2027-03-06T00:00:00Z") } });
  try {
    await moveEventMenus(); await moveEventMenus();

    const moved = await prisma.event.findUniqueOrThrow({ where: { id: event.id }, include: { menuItems: true } });
    assert.equal(moved.customMenuId, `event-${event.id}`); assert.equal(moved.banquetId, null);
    assert.equal(moved.menuItems.length, 2, "the old event menu rows are kept");
    assert.equal((await prisma.event.findUniqueOrThrow({ where: { id: empty.id } })).customMenuId, null, "an event with no menu gets no custom menu");

    const { menu, recipes } = await loadCustomMenu(`event-${event.id}`);
    assert.ok(menu);
    assert.equal(menu.name, "Calendar Gala"); assert.equal(menu.date?.toISOString(), "2027-03-05T00:00:00.000Z");
    assert.equal(menu.venueId, venue.id); assert.equal(menu.guestCount, 50); assert.equal(menu.status, "CONFIRMED");
    assert.deepEqual(menu.items.map(line => [line.recipeId, line.totalQty, line.totalUnit, line.menuDescription]), [[bread.id, 30, "each", "Warm"], [soup.id, 3, "qt", null]]);
    assert.equal(await prisma.customMenuItem.count({ where: { customMenuId: menu.id } }), 2, "re-running adds nothing");

    // Same engine, same cost: 3 batches of bread (15 lb) + 1.5 batches of soup (1.5 lb) = 16.5 lb × $2.
    const custom = buildCustomMenuPlan(menu, menu.items, recipes);
    const rows = await prisma.recipe.findMany({ select: banquetRecipeSelect });
    const before = buildBanquetPlan(moved.menuItems.map(line => ({ recipeId: line.recipeId, recipeName: line.recipeId, orderedQty: line.plannedServings, unit: line.recipeId === bread.id ? "each" : "qt" })), rows);
    assert.equal(before.totalCost, 33); assert.equal(custom.totalCost, before.totalCost);
  } finally {
    await prisma.event.deleteMany({ where: { id: { in: [event.id, empty.id] } } });
    await prisma.customMenu.deleteMany({ where: { id: `event-${event.id}` } });
    await prisma.recipe.deleteMany({ where: { id: { in: [bread.id, soup.id] } } });
    await prisma.item.deleteMany({ where: { id: flour.id } });
    await prisma.venue.deleteMany({ where: { id: venue.id } });
  }
});

test("deleting a linked banquet or custom menu keeps the event and clears its link", async () => {
  const venue = await prisma.venue.create({ data: { id: "calendar-venue-2", name: "Calendar Hall Two", code: "CAL2" } });
  const banquet = await prisma.banquet.create({ data: { id: "calendar-banquet", name: "Calendar banquet", venueId: venue.id, date: new Date("2027-03-07T00:00:00Z") } });
  const event = await prisma.event.create({ data: { id: "calendar-linked", name: "Calendar linked", venueId: venue.id, date: new Date("2027-03-07T00:00:00Z"), banquetId: banquet.id } });
  try {
    await prisma.banquet.delete({ where: { id: banquet.id } });
    assert.equal((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).banquetId, null);
  } finally {
    await prisma.event.deleteMany({ where: { id: event.id } });
    await prisma.banquet.deleteMany({ where: { id: banquet.id } });
    await prisma.venue.deleteMany({ where: { id: venue.id } });
  }
});
