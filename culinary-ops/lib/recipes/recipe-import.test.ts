import test from "node:test";
import assert from "node:assert/strict";
import { RECIPE_IMPORT_EXAMPLE, RECIPE_IMPORT_INSTRUCTIONS } from "./recipe-import-prompt";
import { extractJson, matchIngredient, matchSubRecipe, mergeLines, methodText, recipeNotes, parseQty, parseRecipeImport, lineUnitWorks, type CatalogItem } from "./recipe-import";

const sample = {
  format: "culinary-ops.recipe.v1",
  name: "Smoked Onion Jam",
  category: "Sauce",
  yield: { qty: 2, unit: "quart" },
  allergens: ["allium"],
  ingredients: [
    { name: "Yellow Onion", qty: 5, unit: "lbs", prep: "julienne", group: "Base" },
    { name: "Brown Sugar", qty: "1 1/2", unit: "cups" },
  ],
  method: ["1. Sweat — onions low and slow, 45 min", { action: "Reduce", detail: "add sugar, cook to jammy" }],
};

test("pasted JSON is found inside a fence or surrounding prose", () => {
  const body = JSON.stringify(sample);
  assert.equal(extractJson("Here you go:\n```json\n" + body + "\n```\nEnjoy"), body);
  assert.equal(extractJson("Recipe: " + body + " done."), body);
});

test("a well-formed recipe parses with normalized fractions and steps", () => {
  const result = parseRecipeImport("```json\n" + JSON.stringify(sample) + "\n```");
  assert.ok(result.ok);
  assert.equal(result.recipe.ingredients[1].qty, 1.5);
  assert.deepEqual(result.recipe.allergens, ["allium"]);
  assert.equal(methodText(result.recipe.method), "Sweat — onions low and slow, 45 min\nReduce — add sugar, cook to jammy");
  assert.deepEqual(result.warnings, []);
});

test("common agent spellings are accepted", () => {
  const result = parseRecipeImport(JSON.stringify({
    title: "Pickled Shallots", yield: "1.5 quarts",
    ingredients: [{ name: "Shallot", quantity: "½", unit: "lb", notes: "shaved thin" }],
    steps: "Slice shallots\nCover with hot brine",
    sub_recipes: [{ name: "Pickling Brine", amount: 1, unit: "quart", note: "hot" }],
  }));
  assert.ok(result.ok);
  assert.equal(result.recipe.name, "Pickled Shallots");
  assert.deepEqual(result.recipe.yield, { qty: 1.5, unit: "quarts" });
  assert.equal(result.recipe.ingredients[0].qty, 0.5);
  assert.equal(result.recipe.ingredients[0].prep, "shaved thin");
  assert.equal(result.recipe.subRecipes[0].note, "hot");
  assert.equal(result.recipe.method.length, 2);
});

test("bad input explains what is wrong", () => {
  assert.deepEqual(parseRecipeImport("  "), { ok: false, errors: ["Paste the recipe JSON first."] });
  const notJson = parseRecipeImport("{ name: oops");
  assert.ok(!notJson.ok && notJson.errors[0].startsWith("That isn't valid JSON"));
  const missing = parseRecipeImport(JSON.stringify({ name: "X", yield: { qty: 1, unit: "each" }, ingredients: [] }));
  assert.ok(!missing.ok && missing.errors.some((e) => e.includes("at least one ingredient")));
  const list = parseRecipeImport(JSON.stringify([sample]));
  assert.ok(!list.ok && list.errors[0].includes("one recipe at a time"));
});

test("unknown categories and allergens are warned about, not fatal", () => {
  const result = parseRecipeImport(JSON.stringify({ ...sample, category: "Jams", allergens: ["milk", "unicorn"] }));
  assert.ok(result.ok);
  assert.deepEqual(result.recipe.allergens, ["milk"]);
  assert.equal(result.warnings.length, 2);
});

test("fractions parse; other text passes through for the schema", () => {
  assert.equal(parseQty("3/4"), 0.75);
  assert.equal(parseQty("2 1/4"), 2.25);
  assert.equal(parseQty("1½"), 1.5);
  assert.equal(parseQty("a pinch"), "a pinch");
});

const catalog: CatalogItem[] = [
  { id: "onion", name: "Onion, Yellow", unit: "lb" },
  { id: "sugar", name: "Brown Sugar", unit: "lb" },
  { id: "red", name: "Red Onion", unit: "lb" },
  { id: "egg", name: "Eggs", unit: "dozen" },
];

test("ingredients match exactly, by reordered name, or only suggest", () => {
  assert.deepEqual(matchIngredient("brown sugar", catalog), { kind: "exact", itemId: "sugar", suggestions: [] });
  assert.deepEqual(matchIngredient("Yellow Onions", catalog), { kind: "likely", itemId: "onion", suggestions: [] });
  const loose = matchIngredient("Sweet Onion", catalog);
  assert.equal(loose.kind, "none");
  assert.equal(loose.itemId, null);
  assert.deepEqual(loose.suggestions.sort(), ["onion", "red"]);
  assert.deepEqual(matchIngredient("Saffron", catalog), { kind: "none", itemId: null, suggestions: [] });
  assert.deepEqual(matchIngredient("Lemon Juice, fresh", [...catalog, { id: "basil", name: "Fresh Basil", unit: "lb" }]).suggestions, []);
});

test("sub-recipes match by name only when unambiguous", () => {
  const recipes = [{ id: "a", name: "Chicken Stock", yieldUnit: "quart" }, { id: "b", name: "Stock, Veal", yieldUnit: "quart" }];
  assert.equal(matchSubRecipe("chicken stock", recipes), "a");
  assert.equal(matchSubRecipe("Veal Stock", recipes), "b");
  assert.equal(matchSubRecipe("Beef Stock", recipes), null);
});

test("line units must convert to the ingredient's purchase unit", () => {
  assert.equal(lineUnitWorks("oz", catalog[0]), true);
  assert.equal(lineUnitWorks("cups", catalog[0]), false);
});

test("lines landing on one ingredient merge when units convert", () => {
  const ingredients = [
    { name: "Butter", qty: 1, unit: "lb", prep: "cubed", group: null },
    { name: "Butter", qty: 8, unit: "oz", prep: "melted", group: null },
    { name: "Salt", qty: 1, unit: "tbsp", prep: null, group: null },
    { name: "Garnish", qty: 1, unit: "each", prep: null, group: null },
  ];
  const decisions = [
    { action: "match", itemId: "butter", qty: 1, unit: "lb" },
    { action: "match", itemId: "butter", qty: 8, unit: "ounces" },
    { action: "create", name: "Kosher Salt", category: "Spices & Seasonings", purchaseUnit: "lb", qty: 1, unit: "tbsp" },
    { action: "skip" },
  ] as const;
  const key = (d: (typeof decisions)[number]) => d.action === "match" ? d.itemId : d.action === "create" ? `new:${d.name}` : "";
  const { lines, errors } = mergeLines(ingredients, [...decisions], key as never);
  assert.deepEqual(errors, []);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].quantity, 1.5);
  assert.equal(lines[0].note, "cubed; melted");
  assert.equal(lines[1].unit, "tbsp");

  const clash = mergeLines(ingredients.slice(0, 2), [{ action: "match", itemId: "butter", qty: 1, unit: "lb" }, { action: "match", itemId: "butter", qty: 1, unit: "cup" }], key as never);
  assert.equal(clash.lines.length, 1);
  assert.equal(clash.errors.length, 1);
});

test("the GPT's worked example (Garlic Aioli) imports cleanly, notes after the method", () => {
  const answer = "```json\n" + JSON.stringify(RECIPE_IMPORT_EXAMPLE, null, 2) + "\n```\nCheck: confirm the vinegar's sulfite label.";
  const result = parseRecipeImport(answer);
  assert.ok(result.ok);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.recipe.yield, { qty: 1, unit: "gallon" });
  assert.equal(result.recipe.ingredients.length, 9);
  assert.deepEqual(result.recipe.allergens, ["eggs", "allium", "mustard"]);
  const method = methodText(result.recipe.method, recipeNotes(result.recipe))!.split("\n");
  assert.equal(method[7], "— Notes —");
  assert.equal(method[8], "Fresh garlic, lemon and Dijon in a thick egg-yolk emulsion.");
  assert.ok(method.includes("Batch size: Four runs of about 1 quart each"));
});

test("GPT instructions stay inside a custom GPT's instruction limit", () => {
  // ChatGPT custom GPT instructions are capped near 8,000 characters; keep headroom for local edits.
  assert.ok(RECIPE_IMPORT_INSTRUCTIONS.length < 7600, `${RECIPE_IMPORT_INSTRUCTIONS.length} characters`);
});

test("a recipe-level notes field stays notes; an ingredient note is its prep", () => {
  const result = parseRecipeImport(JSON.stringify({ name: "X", yield: { qty: 1, unit: "each" }, notes: "Plate warm", ingredients: [{ name: "Salt", qty: 1, unit: "oz", note: "fine" }] }));
  assert.ok(result.ok);
  assert.deepEqual(result.recipe.notes, ["Plate warm"]);
  assert.equal(result.recipe.ingredients[0].prep, "fine");
});
