import test, { after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db/prisma";
import { ingredientReplacementPreview, replaceIngredientRecipes } from "../ingredients/ingredient-replacement";
import { importKey } from "./import-match";
import type { RecipeImport } from "./import-plan";
import { saveRecipeImport } from "./import-save";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

test("a reviewed paste saves whole or not at all, and remembers confirmed matches (roadmap 4.11)", async () => {
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } }), stamp = Date.now(), items: string[] = [], recipes: string[] = [];
  const item = async (name: string, unit: string) => { const row = await prisma.item.create({ data: { name: `${name} ${stamp}`, unit, unitCost: 2, priceUpdatedAt: new Date() } }); items.push(row.id); return row; };
  const crumb = await item("Import crumbs", "lb"), butter = await item("Import butter", "lb"), twin = await item("Import crumbs twin", "lb");
  const stock = await prisma.recipe.create({ data: { name: `Import stock ${stamp}`, prodCode: `I${String(stamp).slice(-6)}`, yieldQty: 1, yieldUnit: "gallon" } }); recipes.push(stock.id);
  const line = (source: string, target: RecipeImport["lines"][number]["target"], quantity: number, unit: string, note = ""): RecipeImport["lines"][number] => ({ source, target, quantity, unit, note, group: "" });
  const input: RecipeImport = { name: `Import dish ${stamp}`, category: "Entrée", station: "Hot Line", yieldQty: 4, yieldUnit: "servings", prepMinutes: 15, cookMinutes: 12, shelfLife: "3 days", storage: "Hold cold.\nLabel.", criticalNotes: "Cook to 165°F.",
    allergens: ["wheat", "milk"], steps: ["Mix filling — Stir until smooth.", "Bake dish — Bake at 400°F."], skipped: ["Parsley · to garnish"],
    lines: [line(`crispy crumbs ${stamp}`, { kind: "item", id: crumb.id }, 0.16, "oz", "for the filling"), line(butter.name, { kind: "item", id: butter.id }, 0.12, "oz", "melted"), line(`crispy crumbs ${stamp}`, { kind: "item", id: crumb.id }, 0.25, "oz", "for the topping"),
      line(`pan stock ${stamp}`, { kind: "recipe", id: stock.id }, 1, "quart"), line(`Lemon zest ${stamp}`, { kind: "new", name: `Import zest ${stamp}`, category: "Produce", unit: "lb" }, 0.01, "oz")] };
  try {
    const counts = async () => [await prisma.recipe.count(), await prisma.item.count(), await prisma.recipeImportMatch.count()];
    const before = await counts();
    assert.match((await saveRecipeImport(prisma, admin, { ...input, lines: [...input.lines, line("cups", { kind: "item", id: butter.id }, 1, "cup")] }) as { error: string }).error, /bought by the lb, so cup can't be costed/);
    assert.match((await saveRecipeImport(prisma, admin, { ...input, name: stock.name }) as { error: string }).error, /already exists/);
    assert.equal((await saveRecipeImport(prisma, admin, { ...input, yieldQty: 0 })).ok, false);
    assert.deepEqual(await counts(), before, "a refused import leaves nothing behind");

    const result = await saveRecipeImport(prisma, admin, input);
    assert.ok(result.ok); recipes.unshift(result.recipeId);
    const saved = await prisma.recipe.findUniqueOrThrow({ where: { id: result.recipeId }, include: { items: { include: { item: true }, orderBy: { sortOrder: "asc" } }, components: true, changes: true } });
    const zest = saved.items.at(-1)!; items.push(zest.itemId);
    assert.deepEqual([saved.name, saved.station, saved.yieldQty, saved.prepMinutes, saved.storage, saved.criticalNotes, saved.allergens], [input.name, "Hot Line", 4, 15, "Hold cold.\nLabel.", "Cook to 165°F.", "milk,wheat,gluten"]);
    assert.equal(saved.instructions, input.steps.join("\n"));
    assert.deepEqual(saved.items.map(row => [row.item.name, row.quantity, row.unit, row.note]), [
      [crumb.name, 0.41, "oz", "39% for the filling; 61% for the topping"], [butter.name, 0.12, "oz", "melted"], [`Import zest ${stamp}`, 0.01, "oz", null]]);
    assert.deepEqual([zest.item.unitCost, zest.item.allergens, zest.item.allergenReviewedAt], [0, null, null], "nothing is claimed about a new ingredient");
    assert.deepEqual(saved.components.map(row => [row.childId, row.quantity, row.unit]), [[stock.id, 1, "quart"]]);
    assert.match(saved.changes[0].detail!, /New ingredients: Import zest[\s\S]*Left out: Parsley · to garnish/);
    assert.equal((await saveRecipeImport(prisma, admin, input)).ok, false, "saving the same paste twice does not make a second recipe");

    const memory = async (name: string) => prisma.recipeImportMatch.findUnique({ where: { key: importKey(name) } });
    assert.equal((await memory(`crispy crumbs ${stamp}`))?.itemId, crumb.id);
    assert.equal((await memory(`pan stock ${stamp}`))?.recipeId, stock.id);
    assert.equal((await memory(`Lemon zest ${stamp}`))?.itemId, zest.itemId);
    assert.equal(await memory(butter.name), null, "the catalog's own name needs no memory");

    // Merging a duplicate ingredient carries its remembered wording to the one that stays.
    const { fingerprint } = await prisma.$transaction(tx => ingredientReplacementPreview(tx, crumb.id, twin.id));
    await replaceIngredientRecipes(prisma, { sourceId: crumb.id, targetId: twin.id, fingerprint, removeSource: true, authorId: admin.id });
    assert.equal((await memory(`crispy crumbs ${stamp}`))?.itemId, twin.id);
  } finally {
    for (const id of recipes) await prisma.recipe.deleteMany({ where: { id } });
    await prisma.item.deleteMany({ where: { id: { in: items } } });
  }
  assert.equal(await prisma.recipeImportMatch.count({ where: { label: { contains: String(stamp) } } }), 0, "deleting the ingredient forgets its wording");
});
