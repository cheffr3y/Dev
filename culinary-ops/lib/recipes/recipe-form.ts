import { joinStep, splitStep } from "./method";

// The recipe form as one comparable value, so "unsaved" means the form really differs from the
// saved recipe, not that something was clicked. Method steps and allergens are included.

type Entry = [string, unknown];
const NUMBERS = new Set(["yieldQty", "menuPrice", "prepMinutes", "cookMinutes", "productionPersonMinutes", "holdLifeDays"]);

function tidy(name: string, raw: unknown): string {
  const text = String(raw ?? "").replace(/\r\n?/g, "\n").trim();
  return NUMBERS.has(name) && text !== "" && Number.isFinite(Number(text)) ? String(Number(text)) : text;
}

/** Same text for two forms that would save the same recipe. */
export function recipeFormValue(entries: Iterable<Entry>): string {
  const fields: string[][] = [], allergens: string[] = [], steps: string[] = [];
  for (const [name, raw] of entries) {
    const value = tidy(name, raw);
    if (name === "allergen") allergens.push(value);
    else if (name === "step") { if (value) steps.push(value); }
    else if (name !== "id" && value) fields.push([name, value]); // blank and missing save the same
  }
  return JSON.stringify([fields.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)), allergens.sort(), steps]);
}

export type SavedRecipe = {
  name: string; category: string; station: string | null; yieldQty: number; yieldUnit: string; menuPrice: number | null;
  prepMinutes: number | null; cookMinutes: number | null; productionPersonMinutes: number | null;
  shelfLife: string | null; storage: string | null; criticalNotes: string | null; holdLifeDays: number | null;
  dietOverride: string | null; dietOverrideNote: string | null;
};

/** What an untouched form holds. Inherited allergens are locked in the form, so they are never sent. */
export function savedRecipeValue(recipe: SavedRecipe, steps: string[], allergens: string[], inherited: Iterable<string>): string {
  const locked = new Set(inherited);
  const { name, category, station, yieldQty, yieldUnit, menuPrice, prepMinutes, cookMinutes, productionPersonMinutes, shelfLife, storage, criticalNotes, holdLifeDays, dietOverride, dietOverrideNote } = recipe;
  return recipeFormValue([
    ...Object.entries({ name, category, station, yieldQty, yieldUnit, menuPrice, prepMinutes, cookMinutes, productionPersonMinutes, shelfLife, storage, criticalNotes, holdLifeDays, dietOverride, dietOverrideNote }),
    ...allergens.filter((key) => !locked.has(key)).map((key): Entry => ["allergen", key]),
    ...steps.map((step): Entry => { const { action, detail } = splitStep(step); return ["step", joinStep(action, detail)]; }),
  ]);
}
