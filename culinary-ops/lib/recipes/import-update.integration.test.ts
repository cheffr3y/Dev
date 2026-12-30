import test, { after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db/prisma";
import type { RecipeUpdate } from "./import-plan";
import { loadCurrentRecipe, saveRecipeUpdate } from "./import-update";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

test("a pasted update changes the recipe in place, whole or not at all", async () => {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } }), stamp = Date.now(), items: string[] = [], recipes: string[] = [];
  const item = async (name: string) => { const row = await prisma.item.create({ data: { name: `${name} ${stamp}`, unit: "lb", unitCost: 2, priceUpdatedAt: new Date() } }); items.push(row.id); return row; };
  const make = async (name: string, code: string, extra: object = {}) => { const row = await prisma.recipe.create({ data: { name: `${name} ${stamp}`, prodCode: `${code}${String(stamp).slice(-6)}`, yieldQty: 1, yieldUnit: "gallon", ...extra } }); recipes.unshift(row.id); return row; };
  try {
    const bones = await item("Update bones"), thyme = await item("Update thyme"), pepper = await item("Update pepper"), base = await make("Update base", "A");
    const stock = await make("Update stock", "B", { category: "Stocks", yieldQty: 512, yieldUnit: "fl oz", menuPrice: 3, holdLifeDays: 4, productionPersonMinutes: 30, allergens: "mustard", instructions: "Roast — 30 min\nSimmer — 3 hours",
      items: { create: [{ itemId: bones.id, quantity: 16, unit: "lb" }, { itemId: thyme.id, quantity: 1, unit: "oz" }, { itemId: pepper.id, quantity: 2, unit: "oz", note: "whole" }] }, components: { create: { childId: base.id, quantity: 1, unit: "quart" } } });
    const soup = await make("Update soup", "C", { components: { create: { childId: stock.id, quantity: 1, unit: "quart" } } });
    const oldLine = await prisma.recipeItem.findFirstOrThrow({ where: { recipeId: stock.id, itemId: bones.id } });
    const current = (await loadCurrentRecipe(prisma, stock.id))!;
    assert.deepEqual([...current.loops].sort(), [stock.id, soup.id].sort());
    const line = (target: RecipeUpdate["lines"][number]["target"], quantity: number, unit = "lb", source = "x"): RecipeUpdate["lines"][number] => ({ source, target, quantity, unit, note: "", group: "" });
    const input: RecipeUpdate = { recipeId: stock.id, basis: current.basis, keep: [`item:${pepper.id}`], name: stock.name, category: "Stocks", station: "Kitchen", yieldQty: 512, yieldUnit: "fl oz", prepMinutes: 20, cookMinutes: 345,
      shelfLife: "4 days", storage: "", criticalNotes: "", allergens: ["mustard"], steps: ["Roast bones — 45 min."], skipped: [],
      lines: [line({ kind: "item", id: bones.id }, 20, "lb", bones.name), line({ kind: "new", name: `Update feet ${stamp}`, category: "Poultry", unit: "lb" }, 4, "lb", `Update feet ${stamp}`)] };

    const untouched = async () => JSON.stringify([await loadCurrentRecipe(prisma, stock.id), await prisma.item.count(), await prisma.recipeChange.count({ where: { recipeId: stock.id } })]);
    const before = await untouched();
    const refused = async (change: Partial<RecipeUpdate>, reason: RegExp) => { const result = await saveRecipeUpdate(prisma, admin, { ...input, ...change }); assert.match(result.ok ? "saved" : result.error, reason); };
    await refused({ lines: [...input.lines, line({ kind: "recipe", id: soup.id }, 1, "quart")] }, /is made with this recipe/);
    await refused({ yieldQty: 12, yieldUnit: "servings" }, /measures this recipe in qt/);
    await refused({ name: soup.name }, /already exists/);
    await refused({ basis: "older" }, /changed after you opened/);
    assert.equal(await untouched(), before, "a refused update leaves nothing behind");

    assert.deepEqual(await saveRecipeUpdate(prisma, admin, input), { ok: true, recipeId: stock.id });
    const saved = await prisma.recipe.findUniqueOrThrow({ where: { id: stock.id }, include: { items: { include: { item: true }, orderBy: { sortOrder: "asc" } }, components: true, changes: true, usedIn: true } });
    items.push(saved.items[1].itemId);
    assert.deepEqual(saved.items.map(row => [row.item.name, row.quantity, row.unit, row.note]), [[bones.name, 20, "lb", null], [`Update feet ${stamp}`, 4, "lb", null], [pepper.name, 2, "oz", "whole"]]);
    assert.equal(saved.items[0].id, oldLine.id, "the same line, changed");
    assert.equal(saved.components.length, 0); assert.equal(saved.usedIn.length, 1);
    assert.deepEqual([saved.prodCode, saved.category, saved.menuPrice, saved.holdLifeDays, saved.productionPersonMinutes, saved.allergens, saved.version], [stock.prodCode, "Stocks", 3, 4, 30, "mustard", 2]);
    const { detail } = saved.changes[0];
    for (const text of [`${bones.name}: 16 lb → 20 lb`, `Added Update feet ${stamp}: 4 lb`, `Removed ${thyme.name}: 1 oz`, `Removed ${base.name}: 1 qt`, "Method before this update:\nRoast — 30 min\nSimmer — 3 hours"]) assert.ok(detail!.includes(text), `${text}\nnot in\n${detail}`);

    await refused({}, /changed after you opened/);
    const again = (await loadCurrentRecipe(prisma, stock.id))!, same = { ...input, basis: again.basis, lines: [input.lines[0], line({ kind: "item", id: saved.items[1].itemId }, 4)] };
    assert.equal((await saveRecipeUpdate(prisma, admin, same)).ok, true);
    assert.equal((await prisma.recipe.findUniqueOrThrow({ where: { id: stock.id } })).version, 2, "pasting the same thing again isn't a new version");
  } finally {
    for (const id of recipes) await prisma.recipe.deleteMany({ where: { id } });
    await prisma.item.deleteMany({ where: { id: { in: items } } });
  }
});
