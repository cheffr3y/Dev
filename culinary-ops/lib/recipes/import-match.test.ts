import test from "node:test";
import assert from "node:assert/strict";
import { buildMatcher, importKey } from "./import-match";
import { fittingMeasure, planImport, recipeImportSchema, unitProblem, type ImportCatalog, type RecipeImport } from "./import-plan";
import { CHATGPT_RULES, INGREDIENT_FILE, ingredientListForChatGPT } from "./import-chatgpt";
import { allergenGaps, yieldCheck } from "./import-checks";

const names = ["Butter, Unsalted", "Peanut Butter", "Butter, Salted", "Lemon Juice", "Cream, Heavy Whipping 36%", "Sour Cream", "Crab Meat, Special", "Crab Meat, Jumbo Lump", "Panko", "Salt, Kosher", "Mustard, Dijon", "Mustard Seed", "Tomato, Roma", "Roma Tomatoes", "Mayonnaise, Duke's", "Vinegar, White Wine", "Wine, Dry White", "Shallots", "Onion, Yellow", "Thyme"];
const matcher = buildMatcher([...names.map(name => ({ ref: `item:${name}`, name })), { ref: "recipe:slurry", name: "Starch Slurry 2%" }], new Map([[importKey("House cream"), "item:Cream, Heavy Whipping 36%"], ["gone", "item:deleted"]]));

test("only the same words, or a confirmed earlier match, is trusted", () => {
  const best = (name: string) => { const match = matcher.best(name); return match && [match.ref.split(":")[1], match.how]; };
  assert.deepEqual(best("Unsalted butter"), ["Butter, Unsalted", "exact"]);
  assert.deepEqual(best("Kosher salt"), ["Salt, Kosher", "exact"]);
  assert.deepEqual(best("Shallot"), ["Shallots", "exact"]);
  assert.deepEqual(best("Duke’s mayonnaise"), ["Mayonnaise, Duke's", "exact"]);
  assert.deepEqual(best("house cream"), ["Cream, Heavy Whipping 36%", "remembered"]);
  assert.deepEqual(best("Heavy cream"), ["Cream, Heavy Whipping 36%", "guess"]);
  assert.deepEqual(best("Special-grade canned crab meat"), ["Crab Meat, Special", "guess"]);
  assert.deepEqual(best("House 2% starch slurry"), ["slurry", "guess"]);
  assert.deepEqual(best("Plain panko"), ["Panko", "guess"]);
  assert.deepEqual(best("Fresh thyme"), ["Thyme", "guess"], "fresh and dried herbs differ, so ask");
  assert.deepEqual(best("Roma tomato"), ["Tomato, Roma", "guess"], "two catalog records: the chef decides");
  assert.equal(best("Lemon zest"), null, "zest is not lemon juice");
  assert.equal(best("MSG"), null); assert.equal(best("gone"), null, "a remembered ingredient that was deleted is ignored");
  assert.notEqual(best("Butter")?.[0], "Peanut Butter");
  assert.equal(matcher.ranked("Lemon zest")[0], "item:Lemon Juice", "still offered first in the picker");
});

const catalog: ImportCatalog = {
  items: [
    { id: "crumb", name: "Panko", unit: "lb" }, { id: "oil", name: "Canola Oil", unit: "gallon" },
    { id: "flour", name: "AP Flour", unit: "lb" }, { id: "egg", name: "Eggs", unit: "each" },
    { id: "honey", name: "Honey", unit: "lb", measurementReviewedAt: "2026-01-01", densityGPerMl: 1.42, yieldFactor: 1 },
  ],
  recipes: [{ id: "slurry", name: "Starch Slurry 2%", yieldQty: 510, yieldUnit: "gram" }],
};
const line = (id: string, quantity: number, unit: string, note = "", group = "", kind: "item" | "recipe" = "item"): RecipeImport["lines"][number] => ({ source: id, target: { kind, id }, quantity, unit, note, group });

test("units are checked against how each ingredient is bought", () => {
  const item = (id: string) => ({ kind: "item" as const, id });
  assert.equal(unitProblem("oz", item("flour"), catalog), null);
  assert.equal(unitProblem("cup", item("flour"), catalog), "AP Flour is bought by the lb, so cup can't be costed. Enter a weight instead.");
  assert.equal(unitProblem("oz", item("oil"), catalog), "Canola Oil is bought by the gal, so oz can't be costed. Enter a volume instead.", "weight ounces are not fluid ounces");
  assert.equal(unitProblem("fl oz", item("honey"), catalog), null, "a reviewed density allows it");
  assert.match(unitProblem("fl oz", { kind: "recipe", id: "slurry" }, catalog)!, /is made by the g/);
  assert.deepEqual(fittingMeasure([{ quantity: 2, unit: "cup" }, { quantity: 240, unit: "gram" }], item("flour"), catalog), { quantity: 240, unit: "gram" });
  assert.equal(fittingMeasure([{ quantity: 2, unit: "cup" }], item("flour"), catalog), null);
});

test("an ingredient listed twice becomes one line with a split that scales", () => {
  const plan = planImport({ name: "Crusted tomatoes", lines: [line("crumb", 0.16, "oz", "Crushed fine for the stuffing"), line("egg", 2, "each"), line("crumb", 0.25, "oz", "Whole crumbs for the topping")] }, catalog);
  assert.deepEqual(plan.problems, []);
  assert.deepEqual(plan.lines.map(({ name, quantity, unit, note, from }) => ({ name, quantity, unit, note, from })), [
    { name: "Panko", quantity: 0.41, unit: "oz", note: "39% Crushed fine for the stuffing; 61% Whole crumbs for the topping", from: [0, 2] },
    { name: "Eggs", quantity: 2, unit: "each", note: "", from: [1] }]);
  const mixed = planImport({ name: "Oil twice", lines: [line("flour", 1, "lb", "", "Dough"), line("flour", 8, "oz", "for dusting")] }, catalog);
  assert.deepEqual([mixed.lines[0].quantity, mixed.lines[0].unit, mixed.lines[0].note], [1.5, "lb", "67% Dough; 33% for dusting"]);
});

test("a save is refused for taken names, vanished matches and new ingredients that already exist", () => {
  const plan = planImport({ name: " starch slurry 2% ", lines: [line("nope", 1, "oz"), { ...line("x", 1, "oz"), target: { kind: "new", name: "ap flour", category: "Other", unit: "lb" } }, { ...line("y", 1, "oz"), target: { kind: "new", name: "Lemon Zest", category: "Produce", unit: "lb" } }] }, catalog);
  assert.deepEqual(plan.problems.map(problem => problem.line), [null, 0, 1]);
  assert.match(plan.problems[0].message, /already exists/); assert.match(plan.problems[2].message, /already in your ingredients/);
  assert.equal(recipeImportSchema.safeParse({}).success, false);
});

test("sense checks: allergens both ways, and a yield larger than what went in", () => {
  assert.deepEqual(allergenGaps(["milk", "wheat"], new Map([["milk", ["Butter"]], ["wheat", ["Panko"]], ["allium", ["Shallots"]]])), []);
  assert.match(allergenGaps(["milk", "wheat"], new Map([["milk", ["Butter"]]]))[0], /lists Wheat, but none of the matched ingredients is tagged with it/);
  assert.match(allergenGaps(["milk"], new Map([["milk", ["Butter"]], ["peanuts", ["Peanut Butter"]]]))[0], /^Peanut Butter carries Peanuts, which the recipe doesn't list/);
  assert.deepEqual(allergenGaps([], new Map([["milk", ["Butter"]]])), [], "no list is not a claim of none");
  const lines = planImport({ name: "Sauce", lines: [line("oil", 24, "fl oz"), line("flour", 8, "oz")] }, catalog).lines;
  assert.equal(yieldCheck(lines, catalog.items, 1, "quart"), null);
  assert.equal(yieldCheck(lines, catalog.items, 1, "gallon"), "The ingredients add up to about 0.25 gal, but the yield says 1 gal. Check the yield and the amounts.");
  assert.equal(yieldCheck(lines, catalog.items, 12, "servings"), null);
  assert.equal(yieldCheck(planImport({ name: "S", lines: [line("egg", 2, "each")] }, catalog).lines, catalog.items, 1, "gallon"), null, "an egg has no recorded weight, so stay quiet");
});

test("the ChatGPT export lists names and units only", () => {
  const text = ingredientListForChatGPT([{ name: "Shallots", category: "Produce", unit: "pound" }, { name: "Canola Oil", category: "Oils & Vinegars", unit: "gallon" }], [{ name: "Starch Slurry 2%", yieldUnit: "gram" }], "December 26, 2026");
  assert.match(text, /## Oils & Vinegars\n- Canola Oil \| gal\n\n## Produce\n- Shallots \| lb\n\n## House recipes and sub-recipes\n- Starch Slurry 2% \| g\n$/);
  assert.ok(CHATGPT_RULES.includes(INGREDIENT_FILE) && CHATGPT_RULES.includes("Dressing/Vinaigrette"));
});
