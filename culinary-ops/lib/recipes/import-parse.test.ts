import test from "node:test";
import assert from "node:assert/strict";
import { parseIngredientText, parseMinutes, parseRecipes, parseYield } from "./import-parse";
import { allergensIn } from "./import-allergens";
import { splitStep } from "./method";
import { PEPPER_SAUCE, TOMATO_TWO_CRUMBS } from "./import-paste.fixture";

test("the ChatGPT layout reads into every field, with nothing retyped", () => {
  const [sauce, ...others] = parseRecipes(PEPPER_SAUCE);
  assert.equal(others.length, 0);
  assert.equal(sauce.name, "Roasted Pepper Cream Sauce", "the batch size belongs to the yield");
  assert.deepEqual([sauce.yieldQty, sauce.yieldUnit, sauce.category, sauce.station], [1, "quart", "Sauce", ""]);
  assert.deepEqual([sauce.prepMinutes, sauce.cookMinutes], [8, 20]);
  assert.deepEqual(sauce.ingredients.map(line => [line.measures[0].quantity, line.measures[0].unit, line.name, line.note]), [
    [14, "oz", "Roasted red peppers", "Drained"], [0.75, "fl oz", "Sherry vinegar", ""], [1, "oz", "Shallot", "Thinly sliced"], [16.25, "fl oz", "Heavy cream", ""],
    [60, "gram", "House 2% starch slurry", "Blended and strained"], [2, "oz", "Unsalted butter", "Cold, cut into ½-inch cubes"], [0.15, "oz", "Kosher salt", ""],
  ]);
  assert.equal(sauce.steps.length, 5);
  assert.deepEqual(splitStep(sauce.steps[1]), { action: "Sweat shallot", detail: "Cook in half the butter until soft, 3 minutes." });
  assert.equal(sauce.steps[4], "Hold sauce — Transfer to a covered insert in a 140°F water bath, stirring gently between pickups.", "a step, not storage; citation removed");
  assert.deepEqual(sauce.allergens, ["milk"], "advice about sulfites is shown, not tagged");
  assert.match(sauce.allergenText, /sulfites/);
  assert.ok(sauce.leftovers.some(line => line.startsWith("Equipment — Saucepan")));
  assert.ok(sauce.leftovers.some(line => line.startsWith("For the first run")), "advice after the method is not a step");
  assert.doesNotMatch(JSON.stringify(sauce), /chatgpt\.com|ExampleSteps|ExampleCode/);
});

test("a copied chat: title, storage and allergens are found, chatter is left out", () => {
  const [dish] = parseRecipes(TOMATO_TWO_CRUMBS);
  assert.equal(dish.name, "Baked Green Tomatoes — Cracker Crust");
  assert.deepEqual([dish.yieldQty, dish.yieldUnit, dish.category, dish.station], [1, "servings", "Entrée", "Garde Manger"]);
  assert.deepEqual([dish.prepMinutes, dish.cookMinutes], [10, 12]);
  assert.equal(dish.ingredients.length, 7);
  assert.deepEqual(dish.ingredients[0], { raw: "2 ea · Green tomato slices, 5×6 ct · Cut ½ inch thick", name: "Green tomato slices, 5×6 ct", measures: [{ quantity: 2, unit: "each" }], note: "Cut ½ inch thick", group: "" });
  assert.deepEqual(dish.steps.map(step => splitStep(step).action), ["Prep mise en place", "Top tomatoes", "Bake tomatoes", "Plate tomatoes"]);
  assert.equal(dish.storage, "Hold topped slices covered at 41°F or below and bake in waves.");
  assert.deepEqual(dish.allergens, ["milk", "eggs", "shellfish", "wheat", "gluten", "mustard"]);
  assert.ok(dish.leftovers.some(line => /\$1\.26/.test(line)) && dish.leftovers.some(line => /^Draw me/.test(line)));
});

test("several recipes in one paste stay separate", () => {
  const recipes = parseRecipes(`First filling test\nIngredient\tQty\nFeta, drained weight\t16.00 oz\nLemon juice\t0.25 fl oz\nThat should give you six test plates.\n\nFor 5 slices\tCost\n5 tomato slices\t$7.98\n${TOMATO_TWO_CRUMBS}\nMise — Culinary OpsMise — Culinary Ops recipe for a pepper sauce.. maybe starch?\n\n${PEPPER_SAUCE}`);
  assert.deepEqual(recipes.map(recipe => [recipe.name, recipe.ingredients.length, recipe.steps.length]), [
    ["First filling test", 2, 0], ["Baked Green Tomatoes — Cracker Crust", 7, 4], ["Roasted Pepper Cream Sauce", 7, 5]]);
  assert.deepEqual(recipes[0].ingredients[1].measures, [{ quantity: 0.25, unit: "fl oz" }]);
});

test("the same layout from ChatGPT's Copy button (markdown)", () => {
  const [recipe] = parseRecipes(`# Smoked Tomato Vinaigrette — 2 Qt\nBright and smoky.\n\n| Field | Specification |\n|---|---|\n| **Yield** | 2 qt |\n| **Station** | Garde Manger |\n\n## Ingredients\n\n| Qty | Ingredient | Prep |\n|---:|---|---|\n| 2 lb | Roma tomatoes | Smoked, peeled |\n| **For the emulsion** | | |\n| 1½ cups | Canola oil | |\n\n## Method\n\n1. **Blend base** — Purée the tomatoes until smooth, 2 minutes.\n2. **Emulsify** — Stream in the oil.\n\n**Storage & hold** — Hold at 41°F or below.\n**Shelf life** — 5 days\n**Allergens** — None.`);
  assert.deepEqual([recipe.name, recipe.yieldQty, recipe.yieldUnit, recipe.station, recipe.category], ["Smoked Tomato Vinaigrette", 2, "quart", "Garde Manger", "Dressing/Vinaigrette"]);
  assert.deepEqual(recipe.ingredients.map(line => [line.name, line.measures[0], line.group]), [["Roma tomatoes", { quantity: 2, unit: "lb" }, ""], ["Canola oil", { quantity: 1.5, unit: "cup" }, "Emulsion"]]);
  assert.deepEqual(recipe.steps, ["Blend base — Purée the tomatoes until smooth, 2 minutes.", "Emulsify — Stream in the oil."]);
  assert.deepEqual([recipe.storage, recipe.shelfLife, recipe.allergens], ["Hold at 41°F or below.", "5 days", []]);
});

test("the full house format: category, shelf and hold life, critical and storage blocks", () => {
  const [recipe] = parseRecipes(`Smoked Onion Soup\nSlow onions, smoked stock.\nField\tSpecification\nCategory / Station\tSoup / Hot Line\nYield\t2 gal\nPrep / cook / total\t20 min prep / 1 hour 30 min cook / 2 hours total\nTiming\t20 min prep / 1 hour 30 min cook / 2 hours total\nShelf life\t4 days refrigerated\nHold life\t4 hours at 140°F\nIngredients\nQty\tIngredient\tPrep\n5.00 lb\tYellow onion\tSliced\nMethod\nSlice onions — Slice thin, 10 minutes.\nSimmer soup — Simmer 1 hour.\nCritical / Food Safety\nHot-hold at 135°F or above.\nCool from 135°F to 70°F within 2 hours.\nStorage Instructions\nChill in shallow pans.\nLabel and date.\nAllergens\nMilk, Wheat. Also garlic, onion and gluten. Verify the stock label for sulfites.\niVario Program\nPan 1, manual, 350°F`);
  assert.deepEqual([recipe.name, recipe.category, recipe.station, recipe.yieldQty, recipe.yieldUnit, recipe.prepMinutes, recipe.cookMinutes], ["Smoked Onion Soup", "Soup", "Hot Line", 2, "gallon", 20, 90]);
  assert.deepEqual([recipe.shelfLife, recipe.storage], ["4 days refrigerated", "Hold life: 4 hours at 140°F\nChill in shallow pans.\nLabel and date."]);
  assert.equal(recipe.criticalNotes, "Hot-hold at 135°F or above.\nCool from 135°F to 70°F within 2 hours.");
  assert.equal(recipe.steps.length, 2);
  assert.deepEqual(recipe.allergens, ["milk", "wheat", "gluten", "allium"]);
  assert.ok(recipe.leftovers.includes("Pan 1, manual, 350°F"));
  assert.equal(parseRecipes("Steak\nCategory: entree\nIngredients\n- 1 lb beef")[0].category, "Entrée");
});

test("the house style file's exact order, copied as markdown", () => {
  const [recipe] = parseRecipes(`# Smoked Onion Soup\n*Slow onions in smoked stock.*\n\n| Field | Specification |\n|---|---|\n| Category | Soup |\n| Station | Hot Line |\n| Yield Quantity | 2 |\n| Yield Unit | gal |\n| Venue | Test Kitchen |\n| Application | Lunch |\n| Prep Time | 20 min |\n| Cook Time | 1 hr 30 min |\n| Active / Total Time | 30 min / 2 hr |\n| Shelf Life | 4 days |\n| Hold Life | 4 hours |\n| Equipment | Tilt skillet |\n\n## Ingredients\n\n| Qty | Ingredient | Prep |\n|---:|---|---|\n| 5.00 lb | Yellow onion | Sliced |\n| 1.25 gal | Smoked chicken stock | |\n\n## Method\n\nPrepare mise en place — Slice the onions and preheat the skillet.\nSweat onions — Cook until translucent, about 20 minutes.\n\n## Critical / Food Safety\nHot-hold at 135°F or above.\nReheat to 165°F within 2 hours.\n\n## Storage Instructions\nChill in shallow pans.\nDiscard after 4 days.\n\n## Allergens\n**Major Big 9:** None identified from listed ingredients.\n**Additional Concerns:** Onion, garlic; no cross-contact controls verified.\n\n## Verification Notes\nYield — assumes 10% loss.\nLikely range is 1.8 to 2 gal.\n\n## Plate Build\nLadle — 8 fl oz per bowl.`);
  const { ingredients, leftovers, ...rest } = recipe;
  assert.deepEqual(rest, { name: "Smoked Onion Soup", category: "Soup", categoryStated: true, station: "Hot Line", yieldQty: 2, yieldUnit: "gallon", yieldText: "2 gal", prepMinutes: 20, cookMinutes: 90, shelfLife: "4 days",
    storage: "Hold Life: 4 hours\nChill in shallow pans.\nDiscard after 4 days.", criticalNotes: "Hot-hold at 135°F or above.\nReheat to 165°F within 2 hours.", allergens: ["allium"],
    allergenText: "Major Big 9: None identified from listed ingredients.\nAdditional Concerns: Onion, garlic; no cross-contact controls verified.",
    steps: ["Prepare mise en place — Slice the onions and preheat the skillet.", "Sweat onions — Cook until translucent, about 20 minutes."] });
  assert.equal(ingredients.length, 2);
  for (const kept of ["Yield — assumes 10% loss.", "Ladle — 8 fl oz per bowl.", "Equipment — Tilt skillet"]) assert.ok(leftovers.includes(kept), kept);
});

test("a plain bulleted recipe still reads", () => {
  const [recipe] = parseRecipes(`Sure! Here's a brine that works well.\n\n### Pork Chop Brine\nYield: 1 gallon\nPrep Time: 10 minutes\n\n**Ingredients**\n- 1 gallon water\n- 1 cup (240 g) kosher salt, plus more to taste\n- 3–4 cloves garlic, smashed\n- Black pepper to taste\n\n**Instructions**\n1. Bring half the water to a boil.\n2. Whisk in the salt until dissolved.\n\n**Chef's Notes**\n- Double it for a full case.`);
  assert.deepEqual([recipe.name, recipe.yieldQty, recipe.yieldUnit, recipe.prepMinutes, recipe.category], ["Pork Chop Brine", 1, "gallon", 10, "Marinade/Brine"]);
  assert.deepEqual(recipe.ingredients.map(({ name, measures, note }) => ({ name, measures, note })), [
    { name: "water", measures: [{ quantity: 1, unit: "gallon" }], note: "" },
    { name: "kosher salt", measures: [{ quantity: 1, unit: "cup" }, { quantity: 240, unit: "gram" }], note: "plus more to taste" },
    { name: "garlic", measures: [{ quantity: 3, unit: "clove" }], note: "smashed, up to 4 clove" },
    { name: "Black pepper", measures: [], note: "to taste" }]);
  assert.deepEqual(recipe.steps, ["Bring half the water to a boil.", "Whisk in the salt until dissolved."]);
  assert.ok(recipe.leftovers.includes("Double it for a full case."));
});

test("headed method sections become labelled steps", () => {
  const [recipe] = parseRecipes(`# Chili\n## Ingredients\n- 1 lb beef\n## Method\n### 1. Brown the beef\n- Sear hard\n- Drain the fat\n### 2. Simmer\n- Add everything and simmer 2 hours.`);
  assert.deepEqual(recipe.steps, ["Brown the beef — Sear hard. Drain the fat", "Simmer — Add everything and simmer 2 hours."]);
});

test("ingredient lines: quantities, alternates and packs", () => {
  const read = (text: string) => { const { name, measures, note } = parseIngredientText(text); return [name, ...measures.map(m => `${m.quantity} ${m.unit}`), note]; };
  assert.deepEqual(read("1 1/2 tbsp. smoked paprika"), ["smoked paprika", "1.5 tbsp", ""]);
  assert.deepEqual(read("2 T butter"), ["butter", "2 tbsp", ""]);
  assert.deepEqual(read("2 t salt"), ["salt", "2 tsp", ""]);
  assert.deepEqual(read("1 lb / 454 g ground beef"), ["ground beef", "1 lb", "454 gram", ""]);
  assert.deepEqual(read("2 lb 4 oz brisket"), ["brisket", "2.25 lb", ""]);
  assert.deepEqual(read("2 (28 oz) cans crushed tomatoes"), ["crushed tomatoes", "2 can", "56 oz", ""]);
  assert.deepEqual(read("Kosher salt — 20 g"), ["Kosher salt", "20 gram", ""]);
  assert.deepEqual(read("2 large eggs"), ["large eggs", "2 each", ""]);
  assert.deepEqual(read("1,000 g water"), ["water", "1000 gram", ""]);
  assert.deepEqual(read("a pinch of cayenne"), ["cayenne", "0.0625 tsp", ""]);
  assert.deepEqual(read("1 bunch parsley (flat leaf), chopped"), ["parsley", "1 bunch", "chopped, flat leaf"]);
});

test("yields, times and allergens", () => {
  assert.deepEqual(parseYield("Serves 12"), { quantity: 12, unit: "servings" });
  assert.deepEqual(parseYield("24 buns"), { quantity: 24, unit: "buns" });
  assert.deepEqual(parseYield("12 portions (6 oz each)"), { quantity: 12, unit: "servings" });
  assert.deepEqual(parseYield("Enough for a crowd"), { quantity: null, unit: "servings" });
  assert.equal(parseMinutes("1 hour 30 minutes"), 90); assert.equal(parseMinutes("8–12 min"), 12); assert.equal(parseMinutes("overnight"), null);
  assert.deepEqual(allergensIn("Contains: dairy (butter, cream), tree nuts"), ["milk", "tree_nuts"]);
  assert.deepEqual(allergensIn("Gluten-free, no nuts"), [], "a claim of absence never tags or clears anything");
});

test("text with no ingredient list gives nothing to import", () => {
  assert.deepEqual(parseRecipes("I'd use three shrimp per plate. The shrimp come to $4.79."), []);
  assert.deepEqual(parseRecipes(""), []);
});
