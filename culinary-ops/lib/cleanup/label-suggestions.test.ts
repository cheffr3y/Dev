import assert from "node:assert/strict";
import test from "node:test";
import { suggestLabel } from "./label-suggestions";

const suggest = (category: string, name: string, tags: { diet?: string; allergens?: string } = {}) => {
  const hint = suggestLabel({ name, category, diet: tags.diet ?? null, allergens: tags.allergens ?? null });
  return hint ? [hint.diet, ...hint.allergens].filter(Boolean).join("+") : "";
};

test("plain raw produce and single spices suggest vegan", () => {
  for (const name of ["Roma Tomatoes", "Onion, Yellow Jumbo", "Romaine Hearts 48 ct", "Jalapeño", "Potatoes, Russet 80ct", "Bay leaves", "Blueberries", "Brussels sprouts", "Garlic, peeled"]) {
    if (name !== "Bay leaves") assert.equal(suggest("Produce", name), "vegan", name);
  }
  for (const name of ["Black Pepper, Coarse Grind", "Cumin, ground", "Bay leaves", "Kosher salt", "Cayenne pepper", "Crushed red pepper", "Smoked paprika", "Mustard powder", "Garlic powder", "Star anise"]) {
    assert.equal(suggest("Spices & Seasonings", name), "vegan", name);
  }
});

test("blends, rubs, prepared produce and unknown words suggest nothing", () => {
  for (const name of ["BBQ Rub", "Cajun seasoning", "Taco spice blend", "Garlic salt", "Celery salt", "Salt and pepper", "Lemon pepper", "Chili powder", "Curry powder", "Seasoned salt", "Mustard", "Yellow mustard"]) {
    assert.equal(suggest("Spices & Seasonings", name), "", name);
  }
  for (const name of ["Kimchi", "Guacamole", "Garlic in oil", "Caesar salad kit", "Caramel apples", "Candied ginger", "Marinated mushrooms", "Spring mix with dressing", ""]) {
    assert.equal(suggest("Produce", name), "", name);
  }
  assert.equal(suggest("Dry Goods", "Black pepper"), "", "only spice and produce categories");
});

test("dairy suggests milk, and vegetarian only for plain milk, cream and butter", () => {
  for (const name of ["Whole Milk", "Milk, 2% gallon", "Heavy Cream", "Butter, Unsalted 1 lb", "Half & Half", "Half and half", "Heavy whipping cream", "Sweet cream butter"]) assert.equal(suggest("Dairy", name), "vegetarian+milk", name);
  for (const name of ["Sharp Cheddar", "Parmesan, grated", "Cream cheese", "Sour cream", "Greek yogurt", "Buttermilk", "Chocolate milk", "Whipped cream", "Queso fresco"]) assert.equal(suggest("Dairy", name), "milk", name);
  for (const name of ["Oat milk", "Coconut cream", "Vegan butter", "Dairy-free cheddar", "Non-dairy creamer", "Margarine"]) assert.equal(suggest("Dairy", name), "", name);
  for (const [name, key] of [["Almond Milk", "tree_nuts"], ["Soy milk", "soy"], ["Eggs, large", "eggs"], ["Tofu", "soy"], ["Peanut butter", "peanuts"]]) assert.equal(suggest("Dairy", name), key, name);
});

test("tags already on the ingredient win", () => {
  assert.equal(suggest("Dairy", "Whole milk", { allergens: "milk" }), "vegetarian");
  assert.equal(suggest("Dairy", "Whole milk", { diet: "neither" }), "milk");
  assert.equal(suggest("Dairy", "Whole milk", { diet: "vegetarian", allergens: "dairy" }), "", "older spellings count");
  assert.equal(suggest("Produce", "Celery", { allergens: "fish" }), "", "someone knows something the name doesn't say");
  assert.equal(suggest("Produce", "Garlic", { allergens: "allium" }), "vegan");
});

test("a dismissed allergen is no longer suggested, and the others still are", () => {
  const row = { name: "Caesar dressing", category: "Dressing", diet: null, allergens: null };
  assert.deepEqual(suggestLabel(row)?.allergens, ["milk", "eggs", "fish"]);
  assert.deepEqual(suggestLabel({ ...row, dismissed: ["fish"] })?.allergens, ["milk", "eggs"]);
  assert.equal(suggestLabel({ ...row, dismissed: ["milk", "eggs", "fish"] }), null);
});
