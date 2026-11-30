import test from "node:test";
import assert from "node:assert/strict";
import type { RecipeTreeNode } from "../../components/RecipeBuild";
import { buildCombinedPrep, eventCount } from "./combined-prep";

function recipe(id: string, yieldQty: number, yieldUnit: string, components: RecipeTreeNode["components"] = []): RecipeTreeNode {
  return { id, name: id, yieldQty, yieldUnit, instructions: null, allergens: null, items: [], components } as unknown as RecipeTreeNode;
}

const stock = recipe("Veal Stock", 4, "quart");
const demi = recipe("Demi-glace", 2, "quart", [{ id: "c1", childId: "Veal Stock", quantity: 4, unit: "quart" }]);
const shortRib = recipe("Short Rib", 10, "portion", [{ id: "c2", childId: "Demi-glace", quantity: 1, unit: "quart" }]);
const byId = new Map([stock, demi, shortRib].map(r => [r.id, r]));

test("the same dish on two events is totalled once with each event's share", () => {
  const { menuItems } = buildCombinedPrep([
    { id: "a", label: "Event A", lines: [{ id: "l1", recipeId: "Short Rib", orderedQty: 40, unit: "portion", description: "Plated" }] },
    { id: "b", label: "Event B", lines: [{ id: "l2", recipeId: "Short Rib", orderedQty: 60, unit: "portion", description: null }] },
  ], byId);
  assert.equal(menuItems.length, 1);
  assert.equal(menuItems[0].totalBatches, 10);
  assert.equal(eventCount(menuItems[0]), 2);
  assert.deepEqual(menuItems[0].uses.map(u => [u.eventLabel, u.qty, u.note]), [["Event A", 40, "Plated"], ["Event B", 60, null]]);
});

test("sub-recipes roll up through every level, deepest first, naming the parent dish", () => {
  const { subRecipes } = buildCombinedPrep([
    { id: "a", label: "Event A", lines: [{ id: "l1", recipeId: "Short Rib", orderedQty: 40, unit: "portion", description: null }] },
    { id: "b", label: "Event B", lines: [{ id: "l2", recipeId: "Short Rib", orderedQty: 60, unit: "portion", description: null }] },
  ], byId);
  assert.deepEqual(subRecipes.map(r => r.node.name), ["Veal Stock", "Demi-glace"]);
  const [stockRow, demiRow] = subRecipes;
  assert.equal(demiRow.totalBatches, 5); // 10 quarts of demi
  assert.equal(stockRow.totalBatches, 5); // 5 demi batches × 4 qt = 20 quarts of stock
  assert.deepEqual(demiRow.uses.map(u => [u.eventLabel, u.qty, u.via]), [["Event A", 4, "Short Rib"], ["Event B", 6, "Short Rib"]]);
});

test("a recipe served on one menu and used inside another dish lands in menu items with both uses", () => {
  const { menuItems, subRecipes } = buildCombinedPrep([
    { id: "a", label: "Event A", lines: [{ id: "l1", recipeId: "Demi-glace", orderedQty: 2, unit: "quart", description: null }] },
    { id: "b", label: "Event B", lines: [{ id: "l2", recipeId: "Short Rib", orderedQty: 10, unit: "portion", description: null }] },
  ], byId);
  const demiRow = menuItems.find(r => r.node.name === "Demi-glace");
  assert.ok(demiRow);
  assert.equal(demiRow.totalBatches, 1.5);
  assert.deepEqual(demiRow.uses.map(u => u.via), [null, "Short Rib"]);
  assert.deepEqual(subRecipes.map(r => r.node.name), ["Veal Stock"]);
});

test("missing recipes are flagged, not silently dropped", () => {
  const { missing } = buildCombinedPrep([{ id: "a", label: "Event A", lines: [{ id: "l1", recipeId: "Gone", orderedQty: 1, unit: "each", description: null }] }], byId);
  assert.equal(missing.length, 1);
});
