import assert from "node:assert/strict";
import test from "node:test";
import { likelyMissing, suggestAllergens, untaggedHints, type HintNode } from "./allergen-suggestions";

const keys = (name: string, category = "Dry Goods") => suggestAllergens({ name, category }).map((hint) => hint.key).join();
const item = (id: string, name: string, category: string, extra = {}) => ({ id, name, category, allergens: null, vendorId: "v1", sku: "100", ...extra });

test("the nine major allergens are suggested from the name and category", () => {
  for (const [name, category, expected] of [
    ["Egg, Quail", "Protein", "eggs"], ["Bread, Baguette 12ct", "Bakery", "wheat"], ["Eggs, Yolk", "Dairy", "eggs"], ["Sharp cheddar", "Cheese", "milk"],
    ["Salmon, Atlantic", "Seafood", "fish"], ["Shrimp 16/20", "Seafood", "shellfish"], ["Pecans, halves", "Dry Goods", "tree_nuts"], ["Pine nuts", "Dry Goods", "tree_nuts"],
    ["Peanut oil", "Oils", "peanuts"], ["Flour, AP", "Dry Goods", "wheat"], ["Soy sauce", "Dry Goods", "wheat,soy"], ["Tahini", "Dry Goods", "sesame"],
    ["Worcestershire", "Dry Goods", "fish"], ["Amber lager", "Beverage", "gluten"], ["Caesar dressing", "Dressing", "milk,eggs,fish"],
  ]) assert.equal(keys(name, category), expected, name);
});

test("lookalike names suggest nothing", () => {
  for (const [name, category] of [["Eggplant", "Produce"], ["Coconut milk", "Dry Goods"], ["Butter lettuce", "Produce"], ["Butternut squash", "Produce"], ["Rice flour", "Dry Goods"], ["Corn tortilla", "Dry Goods"],
    ["Oyster mushroom", "Produce"], ["Cocoa butter", "Dry Goods"], ["Ginger beer", "Beverage"], ["Cream of tartar", "Dry Goods"], ["Gluten free bun", "Bakery"], ["Spaghetti squash", "Produce"],
    ["Nutmeg", "Spices"], ["Cake box", "Paper & Disposables"], ["Bread and butter pickles", "Dry Goods"], ["Vegan mayo", "Dry Goods"]]) assert.equal(keys(name, category), "", name);
});

test("a checked label doesn't silence a suggestion, and a dismissal holds only for the same product", () => {
  const quail = item("q", "Egg, Quail", "Protein", { allergenReviewedAt: new Date() });
  const shown = (extra = {}) => untaggedHints({ ...quail, ...extra }).map((hint) => hint.key).join();
  assert.equal(shown(), "eggs");
  assert.equal(shown({ allergens: "egg" }), "", "an older spelling of the tag counts");
  const allergenDismissals = [{ allergen: "eggs", itemName: "Egg, Quail", vendorId: "v1", sku: "100" }];
  assert.equal(shown({ allergenDismissals }), "");
  for (const change of [{ name: "Egg, Quail, peeled" }, { vendorId: "v2" }, { sku: "101" }]) assert.equal(shown({ allergenDismissals, ...change }), "eggs", JSON.stringify(change));
  assert.equal(untaggedHints({ ...quail, name: "Caesar dressing", allergenDismissals: [{ ...allergenDismissals[0], itemName: "Caesar dressing" }] }).map((hint) => hint.key).join(), "milk,fish", "one allergen at a time");
});

test("suggestions reach the parent dish through sub-recipes and by-products", () => {
  const byId = new Map<string, HintNode>([
    ["dish", { name: "Dish", items: [{ item: item("p", "Pork shoulder", "Protein") }], components: [{ childId: "custard" }], byproductUses: [{ quantity: 1, unit: "qt", byproduct: { name: "Whey", recipeId: "ricotta" } }] }],
    ["custard", { name: "Custard", items: [{ item: item("y", "Eggs, Yolk", "Dairy") }], components: [{ childId: "dish" }], byproductUses: [] }],
    ["ricotta", { name: "Ricotta", items: [{ item: item("m", "Whole milk", "Dairy") }], components: [], byproductUses: undefined }],
  ]);
  assert.deepEqual(likelyMissing("dish", byId).map((row) => [row.key, row.itemName, row.via]), [["eggs", "Eggs, Yolk", "Custard"], ["milk", "Whole milk", "Ricotta"]]);
});
