import { RECIPE_CATEGORIES } from "../ingredients/categories";
import { unitLabel } from "./units";

// What ChatGPT needs to know so its recipes paste in cleanly (roadmap 4.11): a short rule block for
// its instructions, and the names and units this catalog uses. No prices, vendors or codes leave the app.

export const INGREDIENT_FILE = "APP_INGREDIENTS.md";

export const CHATGPT_RULES = `Recipe App Import

Every finished recipe is pasted into my recipe app. Follow the house order exactly and never leave out Category, Station, Yield Quantity, Yield Unit, Critical / Food Safety, Storage Instructions or Allergens.

Ingredient names: when an ingredient or house sub-recipe is in ${INGREDIENT_FILE}, use that exact name. Put size, cut and handling in the Prep column. If something is not in the file, use a specific purchasing name and list it under Verification Notes as "New to the app".

Units: use the same kind of unit the file shows for that ingredient: weight (lb, oz, g), volume (fl oz, pt, qt, gal) or each. Write fl oz for volume. Write oz only for weight. If the file and the house style disagree on a unit, the file wins.

One row per ingredient. If it is used twice, give the total and put the split in Prep as percentages, such as "40% filling, 60% topping".

Every row needs a number. Do not write "to taste" or "as needed"; give a starting amount.

Yield Quantity is a single number. Yield Unit is a single unit: qt, gal, lb, each or servings.

Category must be one of: ${RECIPE_CATEGORIES.join(", ")}.

One recipe per reply. Keep discussion before or after the recipe, never inside it.`;

export function ingredientListForChatGPT(items: { name: string; category: string; unit: string }[], recipes: { name: string; yieldUnit: string }[], exported: string): string {
  const groups = new Map<string, string[]>();
  const row = (name: string, unit: string) => `- ${name.replace(/\s+/g, " ").trim()} | ${unitLabel(unit)}`;
  for (const item of items) groups.set(item.category, [...(groups.get(item.category) ?? []), row(item.name, item.unit)]);
  const sorted = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([category, rows]) => `## ${category}\n${rows.sort((a, b) => a.localeCompare(b)).join("\n")}`);
  const house = recipes.map(recipe => row(recipe.name, recipe.yieldUnit)).sort((a, b) => a.localeCompare(b));
  return `# Recipe app ingredient names\n\nExported ${exported}. Use these exact names in recipe ingredient tables. After each name is the unit the app costs it in; write amounts in the same kind of unit (weight, volume or each).\n\n${[...sorted, ...(house.length ? [`## House recipes and sub-recipes\n${house.join("\n")}`] : [])].join("\n\n")}\n`;
}
