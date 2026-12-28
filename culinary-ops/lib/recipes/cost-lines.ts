import { componentLineCost, isUnpriced, lineCost, type RecipeCostNode } from "./costing";

export type CostLine = { id: string; name: string; value: number };
type Recipe = {
  items: { id: string; quantity: number; unit: string; item: Parameters<typeof lineCost>[0]["item"] & { name: string } }[];
  components: { childId: string; quantity: number; unit: string }[];
};

/** Where a batch's cost comes from, biggest first: ingredients and sub-recipes, the small ones added up as "Everything else". */
export function recipeCostLines(recipe: Recipe, costs: Map<string, number>, byId: Map<string, RecipeCostNode & { name: string }>, max = 7): CostLine[] {
  const lines = [
    ...recipe.items.map((line) => ({ id: line.id, name: line.item.name, value: isUnpriced(line.item.unitCost) ? 0 : lineCost(line).cost })),
    ...recipe.components.map((line) => ({ id: line.childId, name: byId.get(line.childId)?.name ?? "Sub-recipe", value: componentLineCost(line, costs, byId) })),
  ].filter((line) => line.value > 0).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  if (lines.length <= max) return lines;
  return [...lines.slice(0, max - 1), { id: "rest", name: "Everything else", value: lines.slice(max - 1).reduce((sum, line) => sum + line.value, 0) }];
}
