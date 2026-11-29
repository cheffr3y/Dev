import assert from "node:assert/strict";
import test from "node:test";
import { planSpecialPromotion } from "./special-promotion";
import type { SpecialDraft } from "./special-costing";

const catalog = { items: [{ id: "flour", name: "Flour" }, { id: "butter", name: "Butter" }], recipes: [{ id: "stock", name: "Chicken Stock" }] };
const draft = (patch: Partial<SpecialDraft> = {}): SpecialDraft => ({
  name: "Pot Pie", venueId: "", menuPrice: 18,
  nodes: [
    { id: "special-root", name: "Pot Pie", yieldQty: 6, yieldUnit: "servings", lines: [
      { id: "a", kind: "ingredient", sourceId: "flour", quantity: 1, unit: "lb" },
      { id: "b", kind: "ingredient", sourceId: "flour", quantity: 0.5, unit: "lb" },
      { id: "c", kind: "recipe", sourceId: "temporary:crust", quantity: 1, unit: "each" },
      { id: "d", kind: "recipe", sourceId: "stock", quantity: 2, unit: "qt" },
    ] },
    { id: "temporary:crust", name: "Pot Pie Crust", yieldQty: 1, yieldUnit: "each", lines: [{ id: "e", kind: "ingredient", sourceId: "butter", quantity: 8, unit: "oz" }] },
    { id: "temporary:unused", name: "Unused Gravy", yieldQty: 1, yieldUnit: "qt", lines: [] },
  ],
  ...patch,
});

test("a special becomes new recipes, children first; catalog recipes are linked, never copied; repeated lines combine", () => {
  const plan = planSpecialPromotion(draft(), catalog);
  assert.ok(plan.ok);
  assert.deepEqual(plan.recipes.map(r => r.name), ["Pot Pie Crust", "Pot Pie"], "the crust exists before the pie links to it; unused temporary recipes are left out");
  const pie = plan.recipes[1];
  assert.equal(pie.menuPrice, 18); assert.equal(plan.recipes[0].menuPrice, null);
  assert.deepEqual(pie.items, [{ itemId: "flour", quantity: 1.5, unit: "lb" }]);
  assert.deepEqual(pie.components, [{ child: { kind: "new", id: "temporary:crust" }, quantity: 1, unit: "each" }, { child: { kind: "recipe", id: "stock" }, quantity: 2, unit: "qt" }]);
});

test("never overwrites a live recipe: an existing or repeated name stops the promotion", () => {
  const taken = planSpecialPromotion(draft(), { ...catalog, recipes: [...catalog.recipes, { id: "x", name: " pot pie " }] });
  assert.equal(taken.ok, false);
  assert.match(taken.ok ? "" : taken.problems.join(" "), /A recipe named "Pot Pie" already exists/);
  const twice = draft(); twice.nodes[1].name = "Pot Pie";
  assert.match(planSpecialPromotion(twice, catalog).ok ? "" : (planSpecialPromotion(twice, catalog) as { problems: string[] }).problems.join(" "), /Two recipes would both be named "Pot Pie"/);
});

test("problems are reported instead of guessed: mixed units, missing catalog entries, empty recipes, cycles", () => {
  const mixed = draft(); mixed.nodes[0].lines[1] = { ...mixed.nodes[0].lines[1], unit: "oz" };
  const missing = draft(); missing.nodes[0].lines[3] = { ...missing.nodes[0].lines[3], sourceId: "gone" };
  const empty = draft(); empty.nodes[1].lines = [];
  const cycle = draft(); cycle.nodes[1].lines.push({ id: "f", kind: "recipe", sourceId: "special-root", quantity: 1, unit: "each" });
  const problems = (d: SpecialDraft) => { const plan = planSpecialPromotion(d, catalog); return plan.ok ? "" : plan.problems.join(" "); };
  assert.match(problems(mixed), /Flour is listed twice in different units \(lb and oz\)/);
  assert.match(problems(missing), /a recipe it uses is no longer in the catalog/);
  assert.match(problems(empty), /Pot Pie Crust has no ingredients or sub-recipes yet/);
  assert.match(problems(cycle), /refers back to itself/);
});
