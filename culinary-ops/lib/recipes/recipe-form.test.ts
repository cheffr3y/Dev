import assert from "node:assert/strict";
import test from "node:test";
import { recipeFormValue, savedRecipeValue } from "./recipe-form";

const recipe = {
  name: "Beer Cheese", category: "Sauce", station: null, yieldQty: 2.5, yieldUnit: "qt", menuPrice: null, prepMinutes: 10, cookMinutes: null,
  productionPersonMinutes: null, shelfLife: null, storage: "Cool fast\r\nLabel", criticalNotes: null, holdLifeDays: 0, dietOverride: null, dietOverrideNote: null,
};
const form = (changes: Record<string, string> = {}, allergens = ["mustard"], steps = ["Build Roux — whisk", "Season"]): Array<[string, string]> => [
  ["id", "abc"],
  ...Object.entries({ menuPrice: "", yieldQty: "2.50", yieldUnit: "qt", name: "Beer Cheese", category: "Sauce", station: "", prepMinutes: "10", cookMinutes: "", productionPersonMinutes: "", criticalNotes: "", storage: "Cool fast\nLabel ", shelfLife: "", holdLifeDays: "0", dietOverride: "", dietOverrideNote: "", ...changes }),
  ...allergens.map((key): [string, string] => ["allergen", key]), ...steps.map((step): [string, string] => ["step", step]),
];
const saved = savedRecipeValue(recipe, ["Build Roux —  whisk", "Season"], ["mustard", "milk"], ["milk"]);

test("an untouched form matches the saved recipe", () => {
  assert.equal(recipeFormValue(form()), saved);
  assert.equal(recipeFormValue(form({}, ["mustard"], ["Build Roux — whisk", "", "Season"])), saved, "a blank step saves nothing");
});

test("every kind of real change is noticed", () => {
  assert.notEqual(recipeFormValue(form({ yieldQty: "2.6" })), saved);
  assert.notEqual(recipeFormValue(form({ menuPrice: "0" })), saved, "a zero price is not a blank price");
  assert.notEqual(recipeFormValue(form({ holdLifeDays: "" })), saved, "clearing a zero counts");
  assert.notEqual(recipeFormValue(form({ storage: "Cool fast" })), saved);
  assert.notEqual(recipeFormValue(form({}, [])), saved);
  assert.notEqual(recipeFormValue(form({}, ["mustard", "soy"])), saved);
  assert.notEqual(recipeFormValue(form({}, ["mustard"], ["Season", "Build Roux — whisk"])), saved, "step order counts");
});

test("a value moved between fields is still a change", () => {
  assert.notEqual(recipeFormValue(form({ station: "Bar" })), recipeFormValue(form({ shelfLife: "Bar" })));
});
