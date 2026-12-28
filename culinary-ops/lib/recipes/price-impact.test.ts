import assert from "node:assert/strict";
import test from "node:test";
import { buildCostMap } from "./costing";
import { priceImpact, withPriceChange } from "./price-impact";

const line = (id: string, quantity: number, unitCost: number) => ({ quantity, unit: "lb", item: { id, unitCost, unit: "lb" } });
const recipe = (id: string, menuPrice: number | null, yieldQty: number, items: ReturnType<typeof line>[], components: { childId: string; quantity: number; unit: string }[] = []) => ({ id, name: id, menuPrice, yieldQty, yieldUnit: "lb", items, components });

test("a price change follows the ingredient into every dish, through sub-recipes and direct uses", () => {
  const recipes = [recipe("sauce", null, 2, [line("butter", 1, 4), line("wine", 1, 2)]), recipe("base", null, 4, [], [{ childId: "sauce", quantity: 1, unit: "lb" }]),
    recipe("steak", 20, 1, [line("beef", 1, 5), line("butter", 0.5, 4)], [{ childId: "base", quantity: 4, unit: "lb" }]), recipe("other", 10, 1, [line("butter", 1, 4)])];
  const costs = buildCostMap(recipes);
  const butter = priceImpact("sauce", { kind: "item", id: "butter" }, recipes, costs);
  assert.equal(butter.batchPart, 4);
  assert.deepEqual(butter.dishes.map((dish) => [dish.id, dish.cost, dish.part]), [["steak", 10, 4]], "half a sauce batch plus the butter on the plate");
  assert.deepEqual(withPriceChange(butter.dishes[0], 50), { cost: 12, foodCost: 60 });
  assert.deepEqual(withPriceChange(butter.dishes[0], 0), { cost: 10, foodCost: 50 });
  const sauce = priceImpact("base", { kind: "recipe", id: "sauce" }, recipes, costs);
  assert.equal(sauce.batchPart, 3); assert.equal(sauce.dishes[0].part, 3);
});
