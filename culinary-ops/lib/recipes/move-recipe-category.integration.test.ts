import test, { after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../db/prisma";
import { CATEGORY_MERGED, moveRecipeCategory, RecipeCategoryChanged } from "./move-recipe-category";

const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid");
if (process.env.PREP_DISPOSABLE_DB !== "1" || url.hostname !== "127.0.0.1" || url.pathname !== "/prep_workflow_test") throw new Error("Disposable database required.");
after(() => prisma.$disconnect());

test("a merge moves one category, keeps version and date, and leaves a history note", async () => {
  const user = { id: "merge-chef", name: "Merge Chef" }, old = new Date("2026-02-03T12:00:00Z"), from = "Merge Sides";
  const make = (id: string, category: string) => prisma.recipe.create({ data: { id: `merge-${id}`, name: `Merge ${id}`, prodCode: `MRG${id}`, category, version: 4, updatedAt: old } });
  const ids = (await Promise.all([make("a", from), make("b", from), make("c", "merge sides"), make("d", "Side")])).map((recipe) => recipe.id);
  const categories = async () => (await prisma.recipe.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" } })).map((recipe) => recipe.category);
  try {
    const before = await categories();
    await assert.rejects(moveRecipeCategory(prisma, { from, to: "Side", expected: 1, user }), /Nothing was moved: “Merge Sides” had 1 recipe when this page loaded and has 2 now/);
    await assert.rejects(moveRecipeCategory(prisma, { from, to: "Made up", expected: 2, user }), RecipeCategoryChanged);
    await assert.rejects(moveRecipeCategory(prisma, { from: "Side", to: "Sauce", expected: 1, user }), RecipeCategoryChanged, "approved categories don't move");
    assert.deepEqual(await categories(), before); assert.equal(await prisma.recipeChange.count({ where: { recipeId: { in: ids } } }), 0);

    await moveRecipeCategory(prisma, { from, to: "Side", expected: 2, user });
    assert.deepEqual(await categories(), ["Side", "Side", "merge sides", "Side"], "only the exact name moves");
    const moved = await prisma.recipe.findUniqueOrThrow({ where: { id: "merge-a" }, include: { changes: true } });
    assert.equal(moved.version, 4); assert.equal(moved.updatedAt.toISOString(), old.toISOString());
    assert.deepEqual(moved.changes.map((change) => [change.summary, change.detail, change.version, change.userName]), [[CATEGORY_MERGED, "Category: Merge Sides → Side", 4, "Merge Chef"]]);
    assert.equal(await prisma.recipeChange.count({ where: { recipeId: "merge-d" } }), 0);
  } finally { await prisma.recipe.deleteMany({ where: { id: { in: ids } } }); }
});
