import { RECIPE_CATEGORIES } from "../ingredients/categories";

// Recipes keep whatever category they were saved with. New and changed values must be on the approved
// list; Cleanup shows the rest and moves them once a manager says where they belong.

/** Where a promoted special is filed. The app sets it, so Cleanup doesn't ask to move it. */
export const PROMOTED_CATEGORY = "Specials";

const approved = new Set(RECIPE_CATEGORIES);
export const isRecipeCategory = (name: string) => approved.has(name);

/** What a save should store. An old category stays until it's merged, and a page left open since a merge can't bring it back. */
export function categoryToSave(submitted: string, current: string | undefined): string {
  return isRecipeCategory(submitted) || current === undefined ? submitted : current;
}

// "Marinade / Brine" → ["marinade", "brine"], "Entrees" → ["entree"].
const partsOf = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split("/")
  .map((part) => part.split(/[^a-z0-9]+/).filter(Boolean).map((word) => word.length > 3 ? word.replace(/ies$/, "y").replace(/([^s])s$/, "$1") : word).join(" ")).filter(Boolean);

/** The approved spelling of a category, when only one fits. A different word ("gar", "Mains") is the chef's call. */
export function suggestRecipeCategory(name: string): string | null {
  const parts = partsOf(name), key = parts.join("/");
  const same = RECIPE_CATEGORIES.filter((category) => partsOf(category).join("/") === key);
  if (same.length) return same.length === 1 ? same[0] : null;
  const shared = RECIPE_CATEGORIES.filter((category) => partsOf(category).some((part) => parts.includes(part)));
  return shared.length === 1 ? shared[0] : null;
}

/** One name on screen for spellings that differ only by case, accents or a plural ("Entrees" reads "Entrée"). Nothing saved changes. */
export function categoryLabel(name: string): string {
  if (isRecipeCategory(name)) return name;
  const key = partsOf(name).join("/"), same = RECIPE_CATEGORIES.filter((category) => partsOf(category).join("/") === key);
  return same.length === 1 ? same[0] : name;
}

export type OtherCategory = { name: string; suggested: string | null; recipes: { id: string; name: string }[] };

/** Categories in use that aren't approved, biggest first. */
export function otherRecipeCategories(recipes: { id: string; name: string; category: string }[]): OtherCategory[] {
  const groups = new Map<string, OtherCategory>();
  for (const { id, name, category } of recipes) {
    if (isRecipeCategory(category) || category === PROMOTED_CATEGORY) continue;
    const group = groups.get(category) ?? { name: category, suggested: suggestRecipeCategory(category), recipes: [] };
    group.recipes.push({ id, name });
    groups.set(category, group);
  }
  return [...groups.values()].sort((a, b) => b.recipes.length - a.recipes.length || a.name.localeCompare(b.name));
}

const sameName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** Recipes that share a name with another one, so the list can tell them apart. */
export function repeatedNames(recipes: { id: string; name: string }[]): Set<string> {
  const byName = new Map<string, string[]>();
  for (const { id, name } of recipes) byName.set(sameName(name), [...(byName.get(sameName(name)) ?? []), id]);
  return new Set([...byName.values()].filter((ids) => ids.length > 1).flat());
}
