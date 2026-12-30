import { z } from "zod";
import { convertIngredientQty, ingredientUnits, recipePurchaseQuantity, type IngredientMeasure } from "../ingredients/measurements";
import { componentBatchFactor } from "./costing";
import { isRecipeCategory } from "./recipe-categories";
import { convertQty, unitFamily, unitLabel, UNIT_OPTIONS } from "./units";
import { tidy, type Measure } from "./import-parse";

// Turns a reviewed paste into recipe rows (roadmap 4.11). The review screen and the save both run
// this, so what the chef saw is what the server checks again. A recipe holds an ingredient once, so
// repeated lines are added up and the split is kept as percentages, which still hold when it scales.

export const importTargetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("item"), id: z.string().min(1).max(200) }),
  z.object({ kind: z.literal("recipe"), id: z.string().min(1).max(200) }),
  z.object({ kind: z.literal("new"), name: z.string().trim().min(1, "Name the new ingredient.").max(200), category: z.string().trim().min(1).max(100), unit: z.string().trim().min(1).max(40) }),
]);
const text = (max: number) => z.string().trim().max(max);
export const recipeImportSchema = z.object({
  name: text(200).min(1, "Give the recipe a name."), category: text(100).refine(isRecipeCategory, "Pick a category from the list."), station: text(100),
  yieldQty: z.number().finite().positive("Enter a yield above 0."), yieldUnit: text(40).min(1, "Enter a yield unit."),
  prepMinutes: z.number().int().min(0).max(100000).nullable(), cookMinutes: z.number().int().min(0).max(100000).nullable(),
  shelfLife: text(500), storage: text(5000), criticalNotes: text(5000), allergens: z.array(z.string().max(40)).max(30),
  steps: z.array(text(5000).min(1)).max(200), skipped: z.array(text(500)).max(200),
  lines: z.array(z.object({ source: text(300), target: importTargetSchema, quantity: z.number().finite().min(0).max(100000000), unit: text(40).min(1), note: text(1000), group: text(100) })).min(1, "Keep at least one ingredient.").max(200),
}).strict();
export type RecipeImport = z.infer<typeof recipeImportSchema>;
/** A paste that changes a recipe already here. `basis` is the recipe as it was reviewed; `keep` holds lines the paste leaves out but the chef wants. */
export const recipeUpdateSchema = recipeImportSchema.extend({
  // An older recipe can still hold a category that isn't on the approved list; categoryToSave decides at the save.
  category: text(100), recipeId: z.string().min(1).max(200), basis: z.string().min(1).max(200), keep: z.array(z.string().min(1).max(210)).max(200),
}).strict();
export type RecipeUpdate = z.infer<typeof recipeUpdateSchema>;
export type ImportTarget = RecipeImport["lines"][number]["target"];

export type ImportItem = IngredientMeasure & { id: string; name: string; unit: string };
export type ImportRecipe = { id: string; name: string; yieldQty: number; yieldUnit: string };
export type ImportCatalog = { items: ImportItem[]; recipes: ImportRecipe[] };
export type PlannedLine = { key: string; target: ImportTarget; name: string; quantity: number; unit: string; note: string; group: string; sortOrder: number; from: number[] };
export type ImportPlan = { lines: PlannedLine[]; problems: { line: number | null; message: string }[] };

const same = (name: string) => name.trim().toLowerCase();
export const targetKey = (target: ImportTarget) => target.kind === "new" ? `new:${same(target.name)}` : `${target.kind}:${target.id}`;

type Resolved = { name: string; costUnit: string; fits(unit: string): boolean; convert(quantity: number, from: string, to: string): number | null; units: string[] };
export function resolveTarget(target: ImportTarget, catalog: ImportCatalog): Resolved | null {
  if (target.kind === "recipe") {
    const recipe = catalog.recipes.find(row => row.id === target.id);
    return recipe ? { name: recipe.name, costUnit: recipe.yieldUnit, fits: unit => componentBatchFactor(1, unit, recipe.yieldQty, recipe.yieldUnit).converted, convert: convertQty,
      units: [...new Set([recipe.yieldUnit, ...UNIT_OPTIONS.flatMap(group => group.units)])].filter(unit => componentBatchFactor(1, unit, recipe.yieldQty, recipe.yieldUnit).converted) } : null;
  }
  const item = target.kind === "new" ? { id: "", name: target.name, unit: target.unit } : catalog.items.find(row => row.id === target.id);
  return item ? { name: item.name, costUnit: item.unit, fits: unit => recipePurchaseQuantity(1, unit, item) != null,
    convert: (quantity, from, to) => convertQty(quantity, from, to) ?? (item.measurementReviewedAt ? convertIngredientQty(quantity, from, to, item) : null),
    units: ingredientUnits(item).filter(unit => recipePurchaseQuantity(1, unit, item) != null) } : null;
}

/** The first way the recipe wrote the amount that this ingredient can be costed in, e.g. the 240 g in "2 cups (240 g)". */
export function fittingMeasure(measures: Measure[], target: ImportTarget, catalog: ImportCatalog): Measure | null {
  const resolved = resolveTarget(target, catalog);
  return measures.find(measure => resolved?.fits(measure.unit)) ?? null;
}

const FAMILY_WORDS = { weight: "a weight", volume: "a volume", count: "a count" };
export function unitProblem(unit: string, target: ImportTarget, catalog: ImportCatalog): string | null {
  const resolved = resolveTarget(target, catalog);
  if (!resolved || resolved.fits(unit)) return null;
  const family = unitFamily(resolved.costUnit);
  return `${resolved.name} is ${target.kind === "recipe" ? "made" : "bought"} by the ${unitLabel(resolved.costUnit)}, so ${unitLabel(unit)} can't be costed. Enter ${family ? FAMILY_WORDS[family] : `it in ${resolved.costUnit}`} instead.`;
}

/** `updating` is the recipe being changed: its own name is free to use, and nothing that contains it (`loops`, itself included) can go in it. */
export function planImport(input: Pick<RecipeImport, "name" | "lines">, catalog: ImportCatalog, updating?: { id: string; loops: ReadonlySet<string> }): ImportPlan {
  const problems: ImportPlan["problems"] = [], grouped = new Map<string, number[]>();
  if (catalog.recipes.some(recipe => recipe.id !== updating?.id && same(recipe.name) === same(input.name))) problems.push({ line: null, message: `A recipe named "${input.name.trim()}" already exists. Change this name so the existing recipe isn't touched.` });
  input.lines.forEach((line, index) => {
    if (!resolveTarget(line.target, catalog)) problems.push({ line: index, message: `"${line.source}" was matched to something that no longer exists. Pick it again.` });
    else if (line.target.kind === "recipe" && updating?.loops.has(line.target.id)) problems.push({ line: index, message: line.target.id === updating.id ? "A recipe can't be an ingredient of itself. Pick something else." : `${resolveTarget(line.target, catalog)!.name} is made with this recipe, so it can't go in it. Pick something else.` });
    else if (line.target.kind === "new" && catalog.items.some(item => same(item.name) === same((line.target as { name: string }).name))) problems.push({ line: index, message: `${line.target.name} is already in your ingredients. Pick it from the list instead.` });
    else {
      const wrong = unitProblem(line.unit, line.target, catalog);
      if (wrong) problems.push({ line: index, message: wrong });
      const key = targetKey(line.target);
      grouped.set(key, [...(grouped.get(key) ?? []), index]);
    }
  });

  const lines = [...grouped].map(([key, from], sortOrder): PlannedLine => {
    const rows = from.map(index => input.lines[index]), [first] = rows, resolved = resolveTarget(first.target, catalog)!;
    const base = { key, target: first.target, name: resolved.name, unit: first.unit, sortOrder, from };
    if (rows.length === 1) return { ...base, quantity: first.quantity, note: first.note, group: first.group };
    const amounts = rows.map((row, position) => {
      const converted = resolved.convert(row.quantity, row.unit, first.unit);
      if (converted == null) problems.push({ line: from[position], message: `${resolved.name} is listed more than once, in ${unitLabel(first.unit)} and ${unitLabel(row.unit)}. Use the same kind of unit so they can be added up.` });
      return converted ?? 0;
    });
    const quantity = tidy(amounts.reduce((sum, amount) => sum + amount, 0));
    return { ...base, quantity, note: splitNote(rows, amounts, quantity), group: rows.every(row => row.group === first.group) ? first.group : "" };
  });
  return { lines, problems };
}

function splitNote(rows: RecipeImport["lines"], amounts: number[], total: number): string {
  let left = 100;
  return rows.map((row, index) => {
    const percent = index === rows.length - 1 ? left : total > 0 ? Math.round(amounts[index] / total * 100) : 0;
    left -= percent;
    const use = [row.group, row.note].filter(Boolean).join(", ") || `addition ${index + 1}`;
    return total > 0 ? `${percent}% ${use}` : use;
  }).join("; ");
}
