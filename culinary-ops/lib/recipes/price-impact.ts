import { buildCostMap, foodCostPct, type RecipeCostNode } from "./costing";
import { parentRecipeIds, type DependencyRecipe } from "./recipe-dependencies";

export type PriceImpactRecipe = {
  id: string; name: string; menuPrice: number | null;
  /** Cost of one yield unit today, and how much of it comes from the ingredient being tested. */
  cost: number; part: number;
};
type Node = RecipeCostNode & { name: string; menuPrice: number | null };

/**
 * How much of this recipe's batch, and of each dish it ends up in, is one ingredient or sub-recipe.
 * Costs are the app's own: each share is today's cost less the cost with that line's price at zero, so
 * a new price only scales `part`. Dishes are the recipes with a menu price, nested uses included.
 */
export function priceImpact(rootId: string, line: { kind: "item" | "recipe"; id: string }, recipes: Node[], costs: Map<string, number>): { batchPart: number; dishes: PriceImpactRecipe[] } {
  const without = buildCostMap(line.kind === "recipe"
    ? recipes.map((recipe) => recipe.id === line.id ? { ...recipe, items: [], components: [] } : recipe)
    : recipes.map((recipe) => ({ ...recipe, items: recipe.items.map((row) => (row.item as { id?: string }).id === line.id ? { ...row, item: { ...row.item, unitCost: 0 } } : row) })));
  const part = (id: string) => (costs.get(id) ?? 0) - (without.get(id) ?? 0);
  const parents = parentRecipeIds(rootId, recipes as unknown as DependencyRecipe[]);
  const dishes = recipes.filter((recipe) => parents.has(recipe.id) && (recipe.menuPrice ?? 0) > 0 && recipe.yieldQty > 0)
    .map((recipe) => ({ id: recipe.id, name: recipe.name, menuPrice: recipe.menuPrice, cost: (costs.get(recipe.id) ?? 0) / recipe.yieldQty, part: part(recipe.id) / recipe.yieldQty }))
    .sort((a, b) => Number(b.id === rootId) - Number(a.id === rootId) || b.part - a.part || a.name.localeCompare(b.name));
  return { batchPart: part(rootId), dishes };
}

/** What a dish costs if that price moves by `percent`. */
export function withPriceChange(dish: { cost: number; part: number; menuPrice: number | null }, percent: number) {
  const cost = dish.cost + dish.part * percent / 100;
  return { cost, foodCost: foodCostPct(cost, dish.menuPrice) };
}
