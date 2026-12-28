import assert from "node:assert/strict";
import test from "node:test";
import { RECIPE_CATEGORIES } from "../ingredients/categories";
import { categoryToSave, otherRecipeCategories, repeatedNames, suggestRecipeCategory } from "./recipe-categories";

test("misspelled categories suggest the approved one; different words suggest nothing", () => {
  const pairs = { Entree: "Entrée", entrees: "Entrée", "Marinade / Brine": "Marinade/Brine", Salads: "Salad", Sides: "Side", "side ": "Side", Stocks: "Stock/Broth", "Garnish / Finishing": "Garnish", Dressings: "Dressing/Vinaigrette", SAUCE: "Sauce", Burgers: "Burger", "fish fry": "Fish Fry" };
  for (const [from, to] of Object.entries(pairs)) assert.equal(suggestRecipeCategory(from), to, from);
  for (const name of ["gar", "Mains", "Brunch", "", "Sauce / Soup", "Specials"]) assert.equal(suggestRecipeCategory(name), null, name);
  for (const name of RECIPE_CATEGORIES) assert.equal(suggestRecipeCategory(name), name);
});

test("saves accept approved categories, keep an old one, and never bring a merged one back", () => {
  assert.equal(categoryToSave("Side", "Sides"), "Side");
  assert.equal(categoryToSave("Sides", "Sides"), "Sides", "an old category still saves");
  assert.equal(categoryToSave("Sides", "Side"), "Side", "a page open since the merge");
  assert.equal(categoryToSave("Anything", "Soup"), "Soup");
  assert.equal(categoryToSave("Side", "Side "), "Side");
});

test("Cleanup lists only unapproved categories, with their recipes", () => {
  const rows = [["1", "Slaw", "Sides"], ["2", "Fries", "Sides"], ["3", "Aioli", "Sauce"], ["4", "Micro mix", "gar"], ["5", "Fish tacos", "Specials"], ["6", "Onions", "Sides "]].map(([id, name, category]) => ({ id, name, category }));
  assert.deepEqual(otherRecipeCategories(rows).map((group) => [group.name, group.suggested, group.recipes.map((recipe) => recipe.name)]),
    [["Sides", "Side", ["Slaw", "Fries"]], ["gar", null, ["Micro mix"]], ["Sides ", "Side", ["Onions"]]]);
});

test("names repeat even when spacing or capitals differ", () => {
  assert.deepEqual([...repeatedNames([{ id: "a", name: "House Aioli" }, { id: "b", name: "house  aioli " }, { id: "c", name: "Ranch" }])], ["a", "b"]);
});
