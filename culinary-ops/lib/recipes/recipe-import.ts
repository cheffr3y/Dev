// Recipe import: the JSON format a recipe-writing agent produces, plus the
// pure parsing and catalog-matching used by the admin import page
// (app/(app)/recipes/import). Nothing here touches the database, so the page
// can parse and match in the browser and the server action can re-check the
// same rules before it writes. See docs/recipe-import.md for the format.

import { z } from "zod";
import { ingredientNameKey } from "../ingredients/ingredient-cleanup";
import { recipePurchaseQuantity, type IngredientMeasure } from "../ingredients/measurements";
import { RECIPE_CATEGORIES } from "../ingredients/categories";
import { parseAllergens } from "./allergens";
import { joinStep, NOTES_MARKER, splitStep } from "./method";
import { canonicalUnit, convertQty } from "./units";

export const RECIPE_IMPORT_FORMAT = "culinary-ops.recipe.v1";

const text = z.string().trim();
const optionalText = text.optional().nullable().transform((v) => v || null);
const optionalNumber = z.coerce.number().finite().min(0).optional().nullable().transform((v) => v ?? null);
const optionalInt = z.coerce.number().int().min(0).optional().nullable().transform((v) => v ?? null);

const ingredientSchema = z.object({
  name: text.min(1, "Every ingredient needs a name"),
  qty: z.coerce.number().finite().min(0),
  unit: text.min(1, "Every ingredient needs a unit"),
  prep: optionalText,
  group: optionalText,
});

const subRecipeSchema = z.object({
  name: text.min(1, "Every sub-recipe needs a name"),
  qty: z.coerce.number().finite().positive(),
  unit: text.min(1, "Every sub-recipe needs a unit"),
  note: optionalText,
});

const stepSchema = z.union([
  text.min(1),
  z.object({ action: text.optional().default(""), detail: text.optional().default("") }),
]);

export const importedRecipeSchema = z.object({
  format: z.string().optional(),
  name: text.min(1, "The recipe needs a name"),
  category: optionalText,
  station: optionalText,
  yield: z.object({ qty: z.coerce.number().finite().positive("Yield qty must be more than 0"), unit: text.min(1) }),
  menuPrice: optionalNumber,
  prepMinutes: optionalInt,
  cookMinutes: optionalInt,
  productionPersonMinutes: optionalInt,
  holdLifeDays: optionalInt,
  shelfLife: optionalText,
  storage: optionalText,
  criticalNotes: optionalText,
  allergens: z.array(text).optional().default([]),
  ingredients: z.array(ingredientSchema).min(1, "The recipe needs at least one ingredient"),
  subRecipes: z.array(subRecipeSchema).optional().default([]),
  method: z.array(stepSchema).optional().default([]),
  // Recipe-card fields the app has no column for. Saved after the method
  // under a Notes marker (see recipeNotes); recipe cards print them as notes.
  description: optionalText,
  application: optionalText,
  equipment: optionalText,
  batchSize: optionalText,
  totalTime: optionalText,
  notes: z.array(text).optional().default([]).transform((lines) => lines.filter(Boolean)),
});

export type ImportedRecipe = z.infer<typeof importedRecipeSchema>;
export type ImportedIngredient = z.infer<typeof ingredientSchema>;

// Agents write "quantity", "amount", "steps", "sub_recipes" and so on. Accept
// the common spellings so a near-miss doesn't fail the whole paste.
const KEY_ALIASES: Record<string, string> = {
  quantity: "qty", amount: "qty", uom: "unit", units: "unit",
  preparation: "prep", prepnote: "prep", section: "group", groupname: "group",
  steps: "method", instructions: "method", directions: "method",
  subrecipes: "subRecipes", components: "subRecipes",
  menuprice: "menuPrice", price: "menuPrice",
  prepminutes: "prepMinutes", preptime: "prepMinutes", cookminutes: "cookMinutes", cooktime: "cookMinutes",
  productionpersonminutes: "productionPersonMinutes", laborminutes: "productionPersonMinutes",
  holdlifedays: "holdLifeDays", shelflife: "shelfLife", criticalnotes: "criticalNotes", haccp: "criticalNotes",
  yieldqty: "yieldQty", yieldunit: "yieldUnit", title: "name", recipename: "name",
  batchsize: "batchSize", totaltime: "totalTime", venue: "application",
};

// "1 1/2", "3/4", "½" and "2.5" all read as numbers; anything else is left
// for the schema to reject with a clear message.
const VULGAR: Record<string, string> = { "¼": " 1/4", "½": " 1/2", "¾": " 3/4", "⅓": " 1/3", "⅔": " 2/3", "⅛": " 1/8" };
export function parseQty(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const s = value.replace(/[¼½¾⅓⅔⅛]/g, (c) => VULGAR[c]).trim();
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = s.match(/^(\d+)\/(\d+)$/);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  return s;
}

type Context = "recipe" | "ingredients" | "subRecipes" | "other";

function normalizeKeys(value: unknown, context: Context = "recipe"): unknown {
  if (Array.isArray(value)) return value.map((v) => normalizeKeys(v, context));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [rawKey, v] of Object.entries(value)) {
    const squashed = rawKey.replace(/[\s_-]/g, "").toLowerCase();
    let key = KEY_ALIASES[squashed] ?? rawKey;
    // "note(s)" on an ingredient is its prep note; on a sub-recipe, its note;
    // on the recipe itself, the recipe's notes.
    if (squashed === "note" || squashed === "notes") key = context === "ingredients" ? "prep" : context === "subRecipes" ? "note" : "notes";
    if (context === "subRecipes" && key === "prep") key = "note";
    const child: Context = key === "ingredients" || key === "subRecipes" ? key : "other";
    out[key] = key === "qty" ? parseQty(v) : normalizeKeys(v, child);
  }
  if (context !== "recipe") return out;
  // "yield": "2 quarts" → { qty: 2, unit: "quarts" }.
  if (typeof out.yield === "string") {
    const m = out.yield.trim().match(/^([\d./\s½¼¾⅓⅔⅛]+?)\s*([a-zA-Z].*)?$/);
    if (m) out.yield = { qty: parseQty(m[1].trim()), unit: m[2]?.trim() || "servings" };
  }
  // Flat "yieldQty"/"yieldUnit" or a bare yield number become { qty, unit }.
  if ("yieldQty" in out || "yieldUnit" in out || typeof out.yield === "number") {
    out.yield = { qty: out.yieldQty ?? out.yield, unit: out.yieldUnit ?? "servings" };
    delete out.yieldQty; delete out.yieldUnit;
  }
  if (typeof out.allergens === "string") out.allergens = out.allergens.split(",");
  if (typeof out.method === "string") out.method = out.method.split(/\r?\n/);
  if (typeof out.notes === "string") out.notes = out.notes.split(/\r?\n/);
  return out;
}

// Pull the JSON object out of whatever was pasted: a ```json fence, or prose
// around it. Takes the first "{" through the last "}".
export function extractJson(pasted: string): string {
  const fenced = pasted.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : pasted;
  // A list of recipes stays a list, so the caller can say "one at a time".
  const isList = body.trimStart().startsWith("[");
  const start = body.indexOf(isList ? "[" : "{");
  const end = body.lastIndexOf(isList ? "]" : "}");
  return start >= 0 && end > start ? body.slice(start, end + 1) : body.trim();
}

export type ParseResult = { ok: true; recipe: ImportedRecipe; warnings: string[] } | { ok: false; errors: string[] };

export function parseRecipeImport(pasted: string): ParseResult {
  if (!pasted.trim()) return { ok: false, errors: ["Paste the recipe JSON first."] };
  let raw: unknown;
  const warnings: string[] = [];
  try { raw = JSON.parse(extractJson(pasted)); }
  catch (error) { return { ok: false, errors: [`That isn't valid JSON: ${error instanceof Error ? error.message : "parse error"}. Paste the whole JSON block from the import GPT.`] }; }
  if (Array.isArray(raw)) return { ok: false, errors: ["That's a list of recipes. Import one recipe at a time."] };
  const parsed = importedRecipeSchema.safeParse(normalizeKeys(raw));
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((issue) => `${issue.path.length ? `${issue.path.join(" › ")}: ` : ""}${issue.message}`) };
  }
  const recipe = parsed.data;
  if (recipe.format && recipe.format !== RECIPE_IMPORT_FORMAT) warnings.push(`Format says "${recipe.format}"; this page reads ${RECIPE_IMPORT_FORMAT}. Check the review closely.`);
  if (recipe.category && !RECIPE_CATEGORIES.includes(recipe.category)) warnings.push(`Category "${recipe.category}" isn't one of the app's categories; it will be saved as "Other" unless you pick one.`);
  const known = new Set(parseAllergens(recipe.allergens.join(",")));
  const unknown = recipe.allergens.filter((a) => parseAllergens(a).length === 0);
  if (unknown.length) warnings.push(`Allergens not recognized and dropped: ${unknown.join(", ")}.`);
  recipe.allergens = [...known];
  if (recipe.method.length === 0) warnings.push("No method steps were included.");
  return { ok: true, recipe, warnings };
}

// --- Method ----------------------------------------------------------------

export function methodText(steps: ImportedRecipe["method"], notes: string[] = []): string | null {
  const lines = steps.map((step) => {
    if (typeof step === "string") {
      const cleaned = step.trim().replace(/^(?:step\s*)?\d+[.):]\s*/i, "");
      const { action, detail } = splitStep(cleaned);
      return joinStep(action, detail);
    }
    return joinStep(step.action, step.detail);
  }).filter(Boolean);
  if (notes.length) lines.push(NOTES_MARKER, ...notes);
  return lines.length ? lines.join("\n") : null;
}

// Labeled note lines, in recipe-card order, from the fields without a column.
export function recipeNotes(recipe: Pick<ImportedRecipe, "description" | "application" | "equipment" | "batchSize" | "totalTime" | "notes">): string[] {
  return [
    recipe.description,
    recipe.application && `Application: ${recipe.application}`,
    recipe.equipment && `Equipment: ${recipe.equipment}`,
    recipe.batchSize && `Batch size: ${recipe.batchSize}`,
    recipe.totalTime && `Total time: ${recipe.totalTime}`,
    ...recipe.notes,
  ].filter((line): line is string => !!line);
}

// --- Catalog matching ------------------------------------------------------

export type CatalogItem = IngredientMeasure & { id: string; name: string; unit: string; category?: string };
export type MatchKind = "exact" | "likely" | "none";
export type IngredientMatch = { kind: MatchKind; itemId: string | null; suggestions: string[] };

const lower = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
// Words that describe condition, not product, so "Lemon Juice, fresh" isn't steered to "Fresh Basil".
const GENERIC = new Set(["fresh", "fine", "large", "small", "medium", "whole", "raw", "organic", "house", "ground", "dried", "frozen", "chopped"]);
const tokens = (s: string) => new Set(ingredientNameKey(s).split(" ").filter((w) => w.length > 1 && !GENERIC.has(w)));

// Exact name (ignoring case/accents) wins; then the duplicate-finder's name key
// ("Tomato, Roma" = "Roma Tomatoes"). Anything looser is only a suggestion —
// the import never guesses that two products are the same.
export function matchIngredient(name: string, catalog: CatalogItem[]): IngredientMatch {
  const exact = catalog.filter((item) => lower(item.name) === lower(name));
  if (exact.length === 1) return { kind: "exact", itemId: exact[0].id, suggestions: [] };
  const key = ingredientNameKey(name);
  const likely = exact.length > 1 ? exact : catalog.filter((item) => ingredientNameKey(item.name) === key);
  if (likely.length === 1) return { kind: "likely", itemId: likely[0].id, suggestions: [] };
  const wanted = tokens(name);
  const scored = catalog.map((item) => {
    const have = tokens(item.name);
    let shared = 0;
    for (const word of wanted) if (have.has(word)) shared++;
    return { id: item.id, score: shared / Math.max(wanted.size, have.size, 1), shared };
  }).filter((s) => s.shared > 0).sort((a, b) => b.score - a.score);
  const suggestions = [...likely.map((i) => i.id), ...scored.map((s) => s.id)].filter((id, i, all) => all.indexOf(id) === i).slice(0, 5);
  return { kind: "none", itemId: null, suggestions };
}

export type CatalogRecipe = { id: string; name: string; yieldUnit: string };

export function matchSubRecipe(name: string, recipes: CatalogRecipe[]): string | null {
  const exact = recipes.filter((r) => lower(r.name) === lower(name));
  if (exact.length === 1) return exact[0].id;
  const key = ingredientNameKey(name);
  const likely = recipes.filter((r) => ingredientNameKey(r.name) === key);
  return likely.length === 1 ? likely[0].id : null;
}

// The recipe line must convert to the ingredient's purchase unit, or it can't
// be costed — the same rule the recipe editor enforces when adding a line.
export function lineUnitWorks(unit: string, item: CatalogItem): boolean {
  return recipePurchaseQuantity(1, canonicalUnit(unit), item) != null;
}

// --- Decisions & final lines -------------------------------------------------

export type LineDecision =
  | { action: "match"; itemId: string; qty: number; unit: string }
  | { action: "create"; name: string; category: string; purchaseUnit: string; qty: number; unit: string }
  | { action: "skip" };

export const lineDecisionSchema: z.ZodType<LineDecision> = z.discriminatedUnion("action", [
  z.object({ action: z.literal("match"), itemId: z.string().min(1), qty: z.number().finite().min(0), unit: text.min(1) }),
  z.object({ action: z.literal("create"), name: text.min(1).max(200), category: text.min(1), purchaseUnit: text.min(1), qty: z.number().finite().min(0), unit: text.min(1) }),
  z.object({ action: z.literal("skip") }),
]);

export type FinalLine = { key: string; quantity: number; unit: string; note: string | null; groupName: string | null; sortOrder: number; sourceNames: string[] };

// One recipe line per ingredient (the schema allows each ingredient once).
// Lines that land on the same ingredient merge when their units convert; the
// prep notes are kept side by side. Quantity and unit come from the review
// (the decision), which starts from the pasted values. `keyFor` names the target ingredient
// (an item id, or the new ingredient's name).
export function mergeLines(
  ingredients: ImportedIngredient[],
  decisions: LineDecision[],
  keyFor: (decision: Exclude<LineDecision, { action: "skip" }>, index: number) => string,
): { lines: FinalLine[]; errors: string[] } {
  const byKey = new Map<string, FinalLine>();
  const errors: string[] = [];
  ingredients.forEach((ingredient, index) => {
    const decision = decisions[index];
    if (!decision || decision.action === "skip") return;
    const key = keyFor(decision, index);
    const unit = canonicalUnit(decision.unit);
    const note = ingredient.prep;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { key, quantity: decision.qty, unit, note, groupName: ingredient.group, sortOrder: byKey.size, sourceNames: [ingredient.name] });
      return;
    }
    const converted = convertQty(decision.qty, unit, existing.unit);
    if (converted == null) {
      errors.push(`"${ingredient.name}" and "${existing.sourceNames[0]}" go to the same ingredient but ${unit} and ${existing.unit} don't convert. Match one of them to a different ingredient, or change a unit.`);
      return;
    }
    existing.quantity += converted;
    existing.sourceNames.push(ingredient.name);
    const notes = [existing.note, note].filter((n): n is string => !!n);
    existing.note = [...new Set(notes)].join("; ") || null;
  });
  return { lines: [...byKey.values()], errors };
}
