import type { ByproductUse } from "../recipes/byproducts";
import type { Prisma } from "@prisma/client";
import { priceGapNames } from "../recipes/costing";

// Which ingredients a count covers. Screens that show the same label must use the same rule here:
//   • in use      Today's integrity card, Cleanup's matching card and the "Data issues" filter
//   • in recipes  the Recipes banner, Cleanup's price lists and the Cleanup badge
//   • on dishes   Today's "this week's dishes" and one custom menu ("on this menu")
// Every count is by ingredient record, so two ingredients with the same name count twice.

// Items have no archive flag. Current operational references define in-use items.
// Old rows from the retired Inventory and Order Guide pages no longer count, nor do past invoices;
// raw ingredients on custom menus (e.g. buns) do.
export const inUseIngredientWhere = {
  OR: [{ recipeItems: { some: {} } }, { festivalOnHand: { some: {} } }, { customMenuItems: { some: {} } }],
} satisfies Prisma.ItemWhereInput;

// The same rule for rows already loaded with their usage counts.
export function isIngredientInUse(count: { recipeItems: number; festivalOnHand: number; customMenuItems: number }) {
  return count.recipeItems > 0 || count.festivalOnHand > 0 || count.customMenuItems > 0;
}

type GapItem = { id: string; name: string; unitCost: number; priceUpdatedAt: Date | null; allergenReviewedAt?: Date | null };
type GapRecipe = { id: string; items: Array<{ item: GapItem }>; components: Array<{ childId: string }>; byproductUses: ByproductUse[] | undefined; };
export type DishLine = { recipeId?: string | null; item?: GapItem | null };

// Price and label gaps on a set of dishes: everything in each recipe's tree, plus purchased
// ingredients served as they are (buns, chips). An ingredient reached both ways counts once.
export function dishGapNames(recipes: GapRecipe[], lines: DishLine[], now: Date = new Date()) {
  const raw = [...new Map(lines.flatMap((line) => !line.recipeId && line.item ? [[line.item.id, line.item] as const] : [])).values()];
  const rawId = (id: string) => `raw-item:${id}`;
  const node = (item: GapItem) => ({ itemId: item.id, unitCost: item.unitCost, priceUpdatedAt: item.priceUpdatedAt, allergenReviewedAt: item.allergenReviewedAt });
  const names = new Map([...recipes.flatMap((recipe) => recipe.items.map(({ item }) => item)), ...raw].map((item) => [item.id, item.name] as const));
  return priceGapNames(
    [...recipes.map((recipe) => ({ id: recipe.id, components: recipe.components, byproductUses: recipe.byproductUses, items: recipe.items.map(({ item }) => node(item)) })),
      ...raw.map((item) => ({ id: rawId(item.id), components: [], byproductUses: undefined, items: [node(item)] }))],
    new Set([...lines.flatMap((line) => line.recipeId ? [line.recipeId] : []), ...raw.map((item) => rawId(item.id))]),
    names, now,
  );
}

// Lists the names behind a count. Records sharing a name read "Butter (2 records)", and
// "and N more" counts records, so the words always add up to the number beside them.
export function gapNameList(names: string[], max = Infinity): string {
  const records = new Map<string, number>();
  for (const name of names) records.set(name, (records.get(name) ?? 0) + 1);
  const shown = [...records].slice(0, max), rest = names.length - shown.reduce((sum, [, n]) => sum + n, 0);
  return shown.map(([name, n]) => n > 1 ? `${name} (${n} records)` : name).join(", ") + (rest ? ` and ${rest} more` : "");
}
