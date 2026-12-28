import { allergenLabel } from "./allergens";
import { hintSelect, likelyMissing, untaggedHints, type LikelyMissing } from "./allergen-suggestions";
import { byproductUseSelect } from "./byproducts";
import { andList } from "./recipe-problems";
import { prisma } from "../db/prisma";

// Likely missing allergens for the dishes on a menu, event or packet, from today's names and tags.

export type DishRef = { recipeId?: string | null; itemId?: string | null };

export async function loadLikelyMissing(refs: DishRef[]): Promise<(ref: DishRef) => LikelyMissing[]> {
  const itemIds = [...new Set(refs.flatMap((ref) => ref.itemId ?? []))];
  const [recipes, items] = await Promise.all([
    refs.some((ref) => ref.recipeId) ? prisma.recipe.findMany({ select: { id: true, name: true, items: { select: { item: { select: hintSelect } } }, components: { select: { childId: true } }, byproductUses: byproductUseSelect } }) : [],
    itemIds.length ? prisma.item.findMany({ where: { id: { in: itemIds } }, select: hintSelect }) : [],
  ]);
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe])), itemById = new Map(items.map((item) => [item.id, item]));
  return ({ recipeId, itemId }) => {
    if (recipeId) return likelyMissing(recipeId, recipeById);
    const item = itemId ? itemById.get(itemId) : undefined;
    return item ? untaggedHints(item).map((hint) => ({ ...hint, itemId: item.id, itemName: item.name, via: null })) : [];
  };
}

/** "a tag for shellfish", "tags for eggs and shellfish", or null when nothing looks missing. */
export function tagsNeeded(missing: LikelyMissing[]): string | null {
  const names = [...new Set(missing.map((row) => allergenLabel(row.key).toLowerCase()))];
  return names.length ? `${names.length === 1 ? "a tag" : "tags"} for ${andList(names)}` : null;
}

/** One line per ingredient and allergen, however many dishes share it. */
export const uniqueMissing = (rows: LikelyMissing[]) => [...new Map(rows.map((row) => [`${row.itemId}:${row.key}`, row])).values()];

/** What prints on a dish that looks like it's missing an allergen. */
export const NOT_VERIFIED = "Allergens not verified";

/**
 * The dishes on a packet that look like they're missing an allergen. They are listed before anything
 * prints, and their recipe cards in `byId` are marked so they print "Allergens not verified".
 */
export async function packetAllergenCheck(dishes: (DishRef & { id: string; name: string })[], byId: Map<string, object>) {
  const missingFor = await loadLikelyMissing(dishes);
  const problems = dishes.flatMap((dish) => {
    const needs = tagsNeeded(missingFor(dish));
    const card: { notVerified?: boolean } | undefined = dish.recipeId ? byId.get(dish.recipeId) : undefined;
    if (needs && card) card.notVerified = true;
    return needs ? [{ id: dish.id, name: dish.name, needs }] : [];
  });
  return { problems, unverified: new Set(problems.map((problem) => problem.id)) };
}
