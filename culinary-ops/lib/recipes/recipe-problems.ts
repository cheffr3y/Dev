import { allergenLabel, effectiveAllergens, type AllergenNode } from "./allergens";
import { likelyMissing, type HintNode, type LikelyMissing } from "./allergen-suggestions";
import { missingProtein, proteinDismissed, proteinPrompt, type ProteinNode } from "./main-protein";
import { splitMethodAndNotes } from "./method";
import type { CostStatus } from "./costing";

// What stops a recipe being ready, worst first. The list shows the first one; the panel and the recipe
// page explain it. "Ready" means none of these.

export type ProblemKey = "allergen" | "empty" | "price" | "unit" | "cost" | "protein" | "method" | "old-price";
export type RecipeProblem = { key: ProblemKey; label: string; why: string };
/** From "allergen" down the list, in the order Jeff set. */
export const PROBLEM_ORDER: ProblemKey[] = ["allergen", "empty", "price", "unit", "cost", "protein", "method", "old-price"];

export type ProblemRecipe = AllergenNode & HintNode & ProteinNode & { id: string; instructions: string | null; checkDismissals?: { check: string; recipeName: string }[] };

export const andList = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
const some = (names: string[], max = 3) => names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : andList(names);

/** Suggestions whose allergen the recipe doesn't already show from something else. */
export function missingAllergens(id: string, byId: Map<string, HintNode & AllergenNode>): LikelyMissing[] {
  const shown = new Set(effectiveAllergens(id, byId));
  return likelyMissing(id, byId).filter((row) => !shown.has(row.key));
}

export function recipeProblems(recipe: ProblemRecipe, byId: Map<string, ProblemRecipe>, cost: CostStatus, prices: { unpriced: string[]; stale: string[] }): RecipeProblem[] {
  const problems: RecipeProblem[] = [];
  const allergens = missingAllergens(recipe.id, byId);
  if (allergens.length) {
    const labels = [...new Set(allergens.map((row) => allergenLabel(row.key).toLowerCase()))];
    problems.push({ key: "allergen", label: `Likely missing ${andList(labels)}`, why: `${some([...new Set(allergens.map((row) => row.itemName))])} ${new Set(allergens.map((row) => row.itemId)).size === 1 ? "isn't" : "aren't"} tagged. Check the label before anyone relies on this list.` });
  }
  const empty = cost.blockers.includes("No ingredients yet");
  if (empty) problems.push({ key: "empty", label: "No ingredients", why: "Nothing has been added, so there is no cost or allergen list." });
  if (prices.unpriced.length) problems.push({ key: "price", label: prices.unpriced.length === 1 ? "Missing a price" : `Missing ${prices.unpriced.length} prices`, why: `No price for ${some(prices.unpriced)}, so the cost would be too low.` });
  const units = cost.blockers.filter((blocker) => /convert/.test(blocker));
  if (units.length) problems.push({ key: "unit", label: "Unit can't convert", why: `${units[0]}. Fix the unit on that line, or set the ingredient's measurements.` });
  // Anything else that stops a cost, including a problem inside a sub-recipe.
  const other = cost.blockers.filter((blocker) => !/convert|No ingredients yet|Missing ingredient price/.test(blocker));
  if (!cost.complete && other.length && !problems.some((problem) => problem.key === "price" || problem.key === "unit"))
    problems.push({ key: "cost", label: other[0], why: other[0] === "Incomplete sub-recipe" ? "A recipe inside this one can't be costed yet." : "The cost can't be worked out until this is fixed." });
  const protein = proteinDismissed(recipe.name, recipe.checkDismissals) ? null : missingProtein(recipe.id, byId);
  if (protein) problems.push({ key: "protein", label: `No ${protein} found`, why: `${proteinPrompt(protein)} The cost may be low.` });
  if (!splitMethodAndNotes(recipe.instructions).steps.length) problems.push({ key: "method", label: "Method missing", why: "There are no steps for the kitchen to follow." });
  if (prices.stale.length) problems.push({ key: "old-price", label: prices.stale.length === 1 ? "An old price" : `${prices.stale.length} old prices`, why: `${some(prices.stale)} ${prices.stale.length === 1 ? "hasn't" : "haven't"} been priced in 90 days.` });
  return problems.sort((a, b) => PROBLEM_ORDER.indexOf(a.key) - PROBLEM_ORDER.indexOf(b.key));
}
