import test from "node:test";
import assert from "node:assert/strict";
import { compareLines, updatedYield, yieldUnitProblem, type CurrentLine } from "./import-changes";
import { planImport, type ImportCatalog, type RecipeImport } from "./import-plan";
import { migratedNotes } from "./method";

const catalog: ImportCatalog = {
  items: [{ id: "bones", name: "Bones", unit: "lb" }, { id: "bay", name: "Bay", unit: "oz" }, { id: "feet", name: "Feet", unit: "lb" }],
  recipes: [{ id: "stock", name: "Stock", yieldQty: 512, yieldUnit: "fl oz" }, { id: "soup", name: "Soup", yieldQty: 1, yieldUnit: "gallon" }],
};
const line = (target: RecipeImport["lines"][number]["target"], quantity: number, unit: string, note = ""): RecipeImport["lines"][number] => ({ source: "x", target, quantity, unit, note, group: "" });
const now = (ref: string, name: string, quantity: number, unit: string, note = ""): CurrentLine => ({ ref, name, quantity, unit, note, group: "" });

test("an update sorts every line into added, changed, same or missing", () => {
  const plan = planImport({ name: "Stock", lines: [line({ kind: "item", id: "bones" }, 20, "lb"), line({ kind: "item", id: "feet" }, 4, "lb"), line({ kind: "item", id: "bay" }, 2, "gram")] }, catalog, { id: "stock", loops: new Set(["stock", "soup"]) });
  assert.deepEqual(plan.problems, [], "its own name is free to use");
  const changes = compareLines([now("item:bones", "Bones", 16, "lb"), now("item:bay", "Bay", 2, "gram"), now("item:thyme", "Thyme", 1, "oz")], plan.lines);
  assert.deepEqual([changes.added.map(row => row.name), changes.changed.map(row => [row.was.quantity, row.line.quantity]), changes.same.map(row => row.name), changes.missing.map(row => row.name)], [["Feet"], [[16, 20]], ["Bay"], ["Thyme"]]);
});

test("a recipe can't take another recipe's name, itself, or something made with it", () => {
  const updating = { id: "stock", loops: new Set(["stock", "soup"]) };
  const problems = (name: string, id: string) => planImport({ name, lines: [line({ kind: "recipe", id }, 1, "quart")] }, catalog, updating).problems.map(problem => problem.message).join(" ");
  assert.match(problems("soup", "stock"), /"soup" already exists[\s\S]*ingredient of itself/);
  assert.match(problems("Stock", "soup"), /Soup is made with this recipe/);
});

test("the yield keeps the recipe's own unit whenever it converts", () => {
  const current = { yieldQty: 512, yieldUnit: "fl oz" };
  assert.deepEqual(updatedYield({ yieldQty: 4, yieldUnit: "gallon" }, current), current);
  assert.deepEqual(updatedYield({ yieldQty: 5, yieldUnit: "gallon" }, current), { yieldQty: 640, yieldUnit: "fl oz" });
  assert.deepEqual(updatedYield({ yieldQty: null, yieldUnit: "servings" }, current), current);
  assert.deepEqual(updatedYield({ yieldQty: 12, yieldUnit: "servings" }, current), { yieldQty: 12, yieldUnit: "servings" });
  const used = { yieldUnit: "fl oz", usedIn: [{ name: "Soup", unit: "quart" }] };
  assert.equal(yieldUnitProblem("gallon", used), null);
  assert.match(yieldUnitProblem("servings", used)!, /Soup measures this recipe in qt/);
});

test("carried-over notes are found with their marker", () => {
  assert.deepEqual(migratedNotes(["Simmer", "— Migrated notes —", "Equipment: rondeau"]), ["— Migrated notes —", "Equipment: rondeau"]);
  assert.deepEqual(migratedNotes(["Simmer"]), []);
});
