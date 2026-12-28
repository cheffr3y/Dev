import assert from "node:assert/strict";
import test from "node:test";
import { buildFestivalProposal } from "./festival-proposal";

const festival = { expectedAttendance: 1000, captureRate: 0.2, bufferPct: 0, laborHours: 0, laborRate: 0, boothFee: 0, equipmentCost: 0, disposablesCost: 0, transportCost: 0, otherCost: 0, salesFeePct: 0, targetMarginPct: 0.3 };
const item = (id: string, unitCost: number) => ({ id, name: id, category: "Dry goods", unitCost, unit: "lb", priceUpdatedAt: new Date("2026-11-01") });
const recipe = (id: string, unitCost: number) => ({ id, yieldQty: 10, yieldUnit: "each", items: [{ quantity: 1, unit: "lb", item: item(`${id}-flour`, unitCost) }], byproductUses: undefined, components: [] });
const line = (id: string, recipeId: string | null) => ({ id, mixPct: 0.5, price: 5, chefOverride: null, bufferPctOverride: null, recipe: recipeId ? { id: recipeId, name: recipeId, yieldUnit: "each" } : null });

test("festival packet totals are complete only when every item is linked and fully costed (roadmap 3.1)", () => {
  const recipes = [recipe("pretzel", 2), recipe("brat", 0)];
  const all = buildFestivalProposal(festival, [line("a", "pretzel")], recipes);
  assert.equal(all.costComplete, true);
  assert.equal(all.completeByMenuItemId.get("a"), true);

  const unpriced = buildFestivalProposal(festival, [line("a", "pretzel"), line("b", "brat")], recipes);
  assert.equal(unpriced.costComplete, false);
  assert.equal(unpriced.completeByMenuItemId.get("a"), true);
  assert.equal(unpriced.completeByMenuItemId.get("b"), false, "a missing ingredient price makes the item an estimate");

  const unlinked = buildFestivalProposal(festival, [line("a", "pretzel"), line("c", null)], recipes);
  assert.equal(unlinked.costComplete, false, "an item with no recipe has no food cost, so totals are estimates");
  assert.equal(unlinked.unlinkedCount, 1);
});
