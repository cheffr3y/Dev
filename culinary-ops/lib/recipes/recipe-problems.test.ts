import assert from "node:assert/strict";
import test from "node:test";
import { missingProtein, proteinDismissed, type ProteinNode } from "./main-protein";
import { recipeProblems, type ProblemRecipe } from "./recipe-problems";

const dish = (name: string, category: string, ingredients: string[], children: string[] = []): ProteinNode => ({ name, category, items: ingredients.map((item) => ({ item: { name: item } })), components: children.map((childId) => ({ childId })), byproductUses: [] });
const check = (name: string, ingredients: string[], category = "Entrée") => missingProtein("a", new Map([["a", dish(name, category, ingredients)]]));

test("a dish named for a protein it doesn't contain is asked about", () => {
  assert.equal(check("Smoked Brisket Plate", ["Pickles", "Onion"]), "brisket");
  assert.equal(check("Honey Wings", ["Honey"], "Starter"), "wings");
  assert.equal(check("Baby Back Ribs", ["BBQ sauce", "Beef base"]), "ribs");
  assert.equal(check("Chicken Pot Pie", ["Carrot", "Chicken stock"]), "chicken", "stock isn't chicken");
  assert.equal(check("Honey Wings", ["Chicken wings, jumbo"], "Starter"), null);
  assert.equal(check("Baby Back Ribs", ["Pork ribs"]), null);
  assert.equal(check("Fish Fry", ["Haddock fillets"], "Fish Fry"), null);
  assert.equal(check("Smash Burger", ["Ground chuck"], "Burger"), null);
});

test("prep, plant-based and flavor-only names are left alone", () => {
  for (const [name, category] of [["Brisket Rub", "Seasoning/Rub"], ["Wing Sauce", "Entrée"], ["Fish Batter", "Dough/Batter"], ["Duck Fat Fries", "Starter"], ["Cauliflower Wings", "Starter"], ["Black Bean Burger", "Burger"], ["Chicken Fried Mushroom", "Entrée"], ["House Salad", "Salad"], ["Quail Egg Toast", "Starter"]])
    assert.equal(check(name, ["Flour"], category), null, name);
  assert.equal(check("Smoked Brisket", []), null, "an empty recipe already says so");
});

test("sub-recipes are searched, and a dismissal ends with the name", () => {
  const byId = new Map([["a", dish("Brisket Sandwich", "Entrée", ["Bun"], ["b"])], ["b", dish("Smoked beef", "Prep/Build", ["Brisket, packer"], ["a"])]]);
  assert.equal(missingProtein("a", byId), null);
  const rows = [{ check: "main-protein", recipeName: "Brisket Sandwich" }];
  assert.equal(proteinDismissed("Brisket Sandwich", rows), true); assert.equal(proteinDismissed("Brisket Sandwich Deluxe", rows), false); assert.equal(proteinDismissed("Brisket Sandwich", []), false);
});

test("problems come worst first, and a possible missing protein doesn't hide the cost", () => {
  const item = (name: string, category: string) => ({ item: { id: name, name, category, allergens: null, vendorId: null, sku: null } });
  const recipe: ProblemRecipe = { id: "a", name: "Brisket Benedict", category: "Entrée", allergens: null, instructions: null, items: [item("Eggs, Yolk", "Dairy"), item("Muffin", "Bakery")], components: [], byproductUses: [] };
  const byId = new Map([["a", recipe]]), done = { total: 3, complete: true, blockers: [] };
  const problems = recipeProblems(recipe, byId, done, { unpriced: [], stale: ["Muffin"] });
  assert.deepEqual(problems.map((row) => row.key), ["allergen", "protein", "method", "old-price"]);
  assert.equal(problems[0].label, "Likely missing eggs and wheat"); assert.match(problems[0].why, /Eggs, Yolk and Muffin aren't tagged/);
  assert.match(problems[1].why, /^No brisket found\. Check the recipe\. The cost may be low\.$/);
  const broken = recipeProblems(recipe, byId, { total: 0, complete: false, blockers: ["Missing ingredient price", "Unit can't convert to the ingredient's cost unit"] }, { unpriced: ["Muffin"], stale: [] });
  assert.deepEqual(broken.map((row) => row.key), ["allergen", "price", "unit", "protein", "method"]);
  const ready = { ...recipe, name: "Muffin", items: [], components: [{ childId: "b" }], instructions: "Toast it" };
  assert.deepEqual(recipeProblems(ready, new Map([["a", ready]]), done, { unpriced: [], stale: [] }), []);
  assert.deepEqual(recipeProblems(ready, new Map([["a", ready]]), { total: 0, complete: false, blockers: ["Incomplete sub-recipe"] }, { unpriced: [], stale: [] }).map((row) => row.key), ["cost"]);
});
