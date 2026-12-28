import assert from "node:assert/strict";
import test from "node:test";
import { byproductBalances, recipeReaches, tagSources, type ByproductPlanRecipe, type ByproductUse } from "./byproducts";
import { effectiveAllergens, type AllergenNode } from "./allergens";
import { effectiveDiet, type DietNode } from "./diet";
import { labelReviewGaps, type LabelReviewNode } from "./label-review";
import { buildCostMap, buildCostStatus, buildPriceGapMap } from "./costing";

const whey = (quantity = 2, unit = "qt"): ByproductUse => ({ quantity, unit, byproduct: { id: "whey", name: "Whey", recipeId: "ricotta" } });
const plan = (id: string, extra: Partial<ByproductPlanRecipe> = {}): ByproductPlanRecipe => ({ id, name: id, yieldQty: 4, yieldUnit: "lb", components: [], ...extra });

test("a by-product carries its maker's allergens, diet and unchecked labels", () => {
  const ricotta = { items: [{ item: { name: "Whole milk", allergens: "milk", diet: "vegetarian" } }], components: [], byproductUses: undefined };
  const braise = { items: [{ item: { name: "Cabbage", allergens: null, diet: "vegan" } }], components: [], byproductUses: [whey()] };
  assert.deepEqual(effectiveAllergens("braise", new Map<string, AllergenNode>([["braise", { ...braise, allergens: null }], ["ricotta", { ...ricotta, allergens: null }]])), ["milk"]);
  const diet = (uses: ByproductUse[]) => effectiveDiet("braise", new Map<string, DietNode>([["braise", { ...braise, byproductUses: uses }], ["ricotta", ricotta]])).diet;
  assert.equal(diet([]), "vegan"); assert.equal(diet([whey()]), "vegetarian");
  const labels = new Map<string, LabelReviewNode>([["braise", { items: [], components: [], byproductUses: [whey()] }], ["ricotta", { items: [{ key: "milk", allergenReviewedAt: null }], components: [], byproductUses: undefined }]]);
  assert.equal(labelReviewGaps("braise", labels).unreviewed, 1);
});

test("a by-product costs nothing and its maker's price gaps stay with the maker", () => {
  const recipe = (id: string, items: { quantity: number; unit: string; item: { unitCost: number; unit: string } }[]) => ({ id, yieldQty: 4, yieldUnit: "lb", items, components: [], byproductUses: id === "braise" ? [whey()] : [] });
  const recipes = [recipe("ricotta", [{ quantity: 2, unit: "lb", item: { unitCost: 3, unit: "lb" } }]), recipe("braise", [{ quantity: 1, unit: "lb", item: { unitCost: 5, unit: "lb" } }])];
  assert.deepEqual([...buildCostMap(recipes)], [["ricotta", 6], ["braise", 5]]);
  assert.equal(buildCostStatus(recipes).get("braise")!.complete, true);
  const gaps = buildPriceGapMap([{ id: "ricotta", items: [{ itemId: "milk", unitCost: 0, priceUpdatedAt: null, allergenReviewedAt: null }], components: [], byproductUses: undefined }, { id: "braise", items: [], components: [], byproductUses: [whey()] }]).get("braise")!;
  assert.deepEqual([gaps.unpriced.size, gaps.unreviewed.size], [0, 1]);
});

test("loops are found through sub-recipes and by-products", () => {
  const graph = [plan("ricotta"), plan("whipped", { components: [{ childId: "ricotta", quantity: 1, unit: "lb" }], byproductUses: [whey()] }), plan("other")];
  assert.equal(recipeReaches("whipped", "ricotta", graph), true); assert.equal(recipeReaches("ricotta", "whipped", graph), false); assert.equal(recipeReaches("other", "ricotta", graph), false);
  assert.deepEqual(tagSources(graph[1]), ["ricotta", "ricotta"]);
});

test("available, needed and short follow the planned batches and convert units", () => {
  const ricotta = plan("ricotta", { byproducts: [{ id: "whey", name: "Whey", quantity: 3, unit: "qt" }] }), braise = plan("braise", { byproductUses: [whey(1, "gal")] });
  const run = (...lines: [string, number | null, string?][]) => byproductBalances(lines.map(([recipeId, quantity, unit]) => ({ recipeId, quantity, unit: unit ?? "lb" })), [ricotta, braise, plan("dish", { components: [{ childId: "braise", quantity: 8, unit: "lb" }] })])[0];
  const row = run(["ricotta", 8], ["braise", 4]);
  assert.deepEqual([row.available, row.needed, row.short, row.unit, row.makerName, row.usedBy.join()], [6, 4, 0, "qt", "ricotta", "braise"]);
  assert.deepEqual([run(["braise", 4]).available, run(["braise", 4]).short], [0, 4], "nothing planned leaves the whole amount short, and adds no batch");
  assert.equal(run(["dish", 4]).needed, 8, "through a sub-recipe");
  assert.equal(run(["ricotta", 4], ["braise", 4, "each"]).needed, null, "an amount that can't convert is unknown, not zero");
  assert.equal(byproductBalances([{ recipeId: "ricotta", quantity: 4, unit: "lb" }], [ricotta]).length, 0, "nothing uses it, nothing to report");
});
