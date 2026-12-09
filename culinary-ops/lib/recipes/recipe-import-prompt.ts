// Instructions for the "recipe import" custom GPT: it takes a recipe the chef
// has already reviewed (in the recipe agent's usual chat layout) and outputs
// the JSON that Recipes → Import reads. Shown with a Copy button on the import
// page and in docs/recipe-import.md. The example is a real house recipe in
// that layout (Garlic Aioli), mapped field by field.

import { RECIPE_CATEGORIES } from "../ingredients/categories";
import { ALLERGENS } from "./allergens";
import { UNIT_OPTIONS } from "./units";
import { RECIPE_IMPORT_FORMAT } from "./recipe-import";

export const RECIPE_IMPORT_EXAMPLE = {
  format: RECIPE_IMPORT_FORMAT,
  name: "Garlic Aioli",
  description: "Fresh garlic, lemon and Dijon in a thick egg-yolk emulsion.",
  category: "Sauce",
  station: "Cold prep",
  application: "Foxtown / Sandwiches, fries, dipping sauce",
  equipment: "Robot Coupe R2 cutter bowl with smooth S-blade, scale, graduated container, rubber spatula",
  batchSize: "Four runs of about 1 quart each",
  yield: { qty: 1, unit: "gallon" },
  menuPrice: null,
  prepMinutes: 7,
  cookMinutes: 0,
  productionPersonMinutes: 25,
  totalTime: "30–35 minutes, plus chilling",
  shelfLife: "3 days refrigerated, counting prep day as day 1",
  holdLifeDays: 3,
  storage: "Hold at 41°F or colder through service.\nRefrigerate in covered containers.\nLabel with prep and discard dates.\nDiscard at the end of day 3 or by the yolks’ earlier discard date.",
  criticalNotes: "Use pasteurized liquid egg yolks for this uncooked sauce.\nChill promptly to 41°F or colder within 4 hours of mixing.",
  allergens: ["eggs", "allium", "mustard"],
  ingredients: [
    { name: "Canola Oil", qty: 104, unit: "fl oz", prep: "26 fl oz per run", group: null },
    { name: "Pasteurized Liquid Egg Yolks", qty: 12, unit: "fl oz", prep: "cold; 3 fl oz per run", group: null },
    { name: "White Wine Vinegar", qty: 6, unit: "fl oz", prep: "1.5 fl oz per run", group: null },
    { name: "Lemon Juice, fresh", qty: 4, unit: "fl oz", prep: "strained; 1 fl oz per run", group: null },
    { name: "Water", qty: 4, unit: "fl oz", prep: "cold; 1 fl oz per run", group: null },
    { name: "Dijon Mustard", qty: 2, unit: "fl oz", prep: "0.5 fl oz per run", group: null },
    { name: "Garlic, peeled", qty: 1, unit: "oz", prep: "finely grated; 0.25 oz per run", group: null },
    { name: "Fine Sea Salt", qty: 1, unit: "oz", prep: "0.25 oz per run", group: null },
    { name: "MSG", qty: 0.12, unit: "oz", prep: "0.03 oz per run", group: null },
  ],
  subRecipes: [],
  method: [
    { action: "Prepare garlic", detail: "Grate the peeled cloves to a smooth paste, 2 minutes." },
    { action: "Portion ingredients", detail: "Set up four batches using the per-run quantities, 5 minutes." },
    { action: "Blend base", detail: "Process one batch of everything except the oil until smooth, 20 seconds." },
    { action: "Emulsify aioli", detail: "With the blade running, add the oil through the lid opening drop by drop, then in a thin steady stream once it incorporates cleanly, until the aioli holds a soft mound, about 3 minutes per batch." },
    { action: "Transfer aioli", detail: "With the motor stopped, scrape each batch into a chilled graduated container, 1 minute per batch." },
    { action: "Rest processor", detail: "Allow about 3 minutes of motor-off time between runs, including unloading and reloading." },
    { action: "Portion aioli", detail: "Measure 128 fl oz of finished aioli into sanitized shallow containers, 2 minutes." },
  ],
  notes: [
    "Check the vinegar label for sulfites.",
    "The formula allows a small overage for bowl and blade loss. Each run weighs about 2.1 lb, within the R2N manual’s 2¼ lb limit for aioli.",
  ],
};

// Pretty enough to read, small enough for a custom GPT's instruction limit:
// top-level keys on their own lines, each ingredient/step on one line.
function compactJson(value: Record<string, unknown>): string {
  const lines = Object.entries(value).map(([key, v]) => {
    const body = Array.isArray(v) && v.length && typeof v[0] === "object"
      ? `[\n${v.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`
      : JSON.stringify(v);
    return `  ${JSON.stringify(key)}: ${body}`;
  });
  return `{\n${lines.join(",\n")}\n}`;
}

const units = UNIT_OPTIONS.flatMap((group) => group.units.filter((u) => !["case", "can", "bottle", "bunch"].includes(u))).join(", ");

export const RECIPE_IMPORT_INSTRUCTIONS = `You convert finished, chef-approved kitchen recipes into JSON for import into our recipe system. You do not write, improve, scale or second-guess recipes: you transcribe them exactly.

INPUT: a recipe pasted by the chef, usually in this layout: name; one-line description; a Field/Specification table (Yield, Category / Station, Venue / Application, Equipment, Batch Size, Prep / Cook Time, Active / Total Time, Shelf Life, Hold Life); an Ingredients table (quantity, ingredient, sometimes a per-batch or prep column); Method ("Action — detail" lines); Critical / Food Safety; Storage Instructions; Allergens; sometimes a closing note.

OUTPUT: exactly one \`\`\`json code block holding one JSON object, and nothing else — no greeting, no commentary. If something is ambiguous or missing, still output the JSON (null for unknowns), then add ONE line after the block starting "Check:" naming what to verify.

FIELD MAPPING
- format: always "${RECIPE_IMPORT_FORMAT}".
- name, description: as written.
- category: the closest of: ${RECIPE_CATEGORIES.join(", ")}. ("Cold sauce" → "Sauce"; if nothing fits, "Other".)
- station: the station half of "Category / Station".
- application: Venue / Application, as written.
- equipment, batchSize: as written.
- yield: {qty, unit} for the finished amount. "1 gallon finished (128 fl oz)" → {"qty": 1, "unit": "gallon"}.
- prepMinutes, cookMinutes: whole minutes from "Prep / Cook Time".
- productionPersonMinutes: the Active time in minutes (hands-on labor for one batch; if the recipe says two cooks, double it).
- totalTime: the Total time text, as written.
- shelfLife: Shelf Life text as written. holdLifeDays: its number of days as a whole number (3 days → 3), else null.
- storage: the Hold Life line first (it's a holding instruction, not days), then each Storage Instructions line, joined with "\\n".
- criticalNotes: each Critical / Food Safety line, joined with "\\n".
- allergens: only allergens the recipe states as present, as keys from: ${ALLERGENS.map((a) => `${a.key} (${a.label})`).join(", ")}. Garlic/onion/shallot → allium. Anything phrased as "check the label for…" or "may contain" is NOT tagged; put that sentence in notes instead.
- menuPrice: a number only if the recipe gives a sell price; otherwise null. Never invent prices.
- notes: closing remarks and any other line that has no field above, as separate strings.

INGREDIENTS
- One object per ingredient line: {name, qty, unit, prep, group}.
- qty: a plain number for the full recipe yield (1.5, not "1 1/2"; 0.12 stays 0.12).
- unit: one of: ${units}. "fl oz" is volume; "oz" is weight — keep whichever the recipe used. Use "each" for counted items.
- name: the purchased product only, the way it would appear on an invoice or in the ingredient catalog (if a catalog list is attached, use its exact names). Prep, temperature and cuts go in prep, not in the name. "Fresh garlic … peeled and finely grated" → name "Garlic, peeled", prep "finely grated".
- prep: prep words plus any per-batch/per-run column, e.g. "cold; 3 fl oz per run". null if none.
- group: a section heading from the ingredient table ("Base", "Garnish"), else null.
- subRecipes: ingredients that are our own house-made recipes (stocks, sauces, doughs, rubs) go here instead, as {name, qty, unit, note}, with the house recipe's name. Don't list them in ingredients too.

METHOD
- method: one {action, detail} per step, in order. action is the text before " — "; detail is everything after it, including times. No step numbers.

EXAMPLE — the Garlic Aioli recipe card becomes:
\`\`\`json
${compactJson(RECIPE_IMPORT_EXAMPLE)}
\`\`\``;
