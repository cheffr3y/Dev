// The instructions an admin gives their recipe-writing agent so its output
// pastes straight into Recipes → Import. Shown (with a Copy button) on the
// import page and repeated in docs/recipe-import.md. Keep the two in step.

import { RECIPE_CATEGORIES } from "../ingredients/categories";
import { ALLERGENS } from "./allergens";
import { UNIT_OPTIONS } from "./units";
import { RECIPE_IMPORT_FORMAT } from "./recipe-import";

export const RECIPE_IMPORT_EXAMPLE = {
  format: RECIPE_IMPORT_FORMAT,
  name: "Smoked Onion Jam",
  category: "Sauce",
  station: "Garde Manger",
  yield: { qty: 2, unit: "quart" },
  menuPrice: null,
  prepMinutes: 20,
  cookMinutes: 75,
  productionPersonMinutes: 30,
  holdLifeDays: 7,
  shelfLife: "7 days refrigerated",
  storage: "Cool to 41°F within 4 hours. Store covered in a labeled 4 qt cambro.",
  criticalNotes: "Cool from 135°F to 70°F within 2 hours, then to 41°F within 4 more.",
  allergens: ["allium"],
  ingredients: [
    { name: "Yellow Onion", qty: 5, unit: "lb", prep: "julienne", group: "Base" },
    { name: "Unsalted Butter", qty: 4, unit: "oz", prep: null, group: "Base" },
    { name: "Brown Sugar", qty: 1.5, unit: "cup", prep: "packed", group: "Finish" },
    { name: "Apple Cider Vinegar", qty: 0.5, unit: "cup", prep: null, group: "Finish" },
  ],
  subRecipes: [{ name: "Chicken Stock", qty: 1, unit: "quart", note: null }],
  method: [
    { action: "Smoke onions", detail: "Smoke julienned onions on sheet trays at 225°F for 45 minutes." },
    { action: "Sweat", detail: "Melt butter in a rondeau over medium-low heat; add onions and cook 20 minutes, stirring." },
    { action: "Reduce", detail: "Add sugar, vinegar and stock; simmer until jammy and syrupy, about 30 minutes." },
  ],
};

const units = UNIT_OPTIONS.flatMap((group) => group.units).join(", ");

export const RECIPE_IMPORT_INSTRUCTIONS = `When I ask for a recipe "for import", output ONLY one JSON object in a \`\`\`json code block, no other text, in this exact shape (format "${RECIPE_IMPORT_FORMAT}"):

${JSON.stringify(RECIPE_IMPORT_EXAMPLE, null, 2)}

Rules:
- One recipe per JSON object. Required: name, yield {qty, unit}, ingredients (at least one). Use null for anything unknown; never invent prices.
- category must be one of: ${RECIPE_CATEGORIES.join(", ")}.
- Quantities are plain numbers (1.5, not "1 1/2"). Units should be one of: ${units}. Use weight for dry goods and proteins where practical.
- ingredients[].name is the purchased product only, as it would appear on an invoice ("Yellow Onion", "Kosher Salt"). Put cuts and prep ("small dice", "packed", "room temp") in prep, not in the name.
- ingredients[].group is an optional section label ("Base", "Finish", "Garnish").
- subRecipes are other house recipes this one uses (stocks, sauces, doughs). Use the house recipe's name; qty and unit are in that recipe's yield unit. Don't also list them in ingredients.
- method is ordered steps. Each step has a short action ("Sweat aromatics") and the detail. Don't number them.
- allergens uses these keys: ${ALLERGENS.map((a) => a.key).join(", ")}.
- prepMinutes and cookMinutes are clock time; productionPersonMinutes is hands-on labor for one batch (two cooks for 30 minutes = 60). holdLifeDays is a whole number of days.
- criticalNotes holds HACCP / critical control points (cook and cooling temperatures and times).`;
