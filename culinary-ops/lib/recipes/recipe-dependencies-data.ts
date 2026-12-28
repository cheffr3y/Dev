import { prisma } from "../db/prisma";
import { tagSources } from "./byproducts";
import { preciseNum } from "./costing";
import { buildConsumerTree, parentRecipeIds, type DependencyRecipe, type RecipeConsumer } from "./recipe-dependencies";

// Recipes are already authorized and loaded by the detail page. Only the root's
// input graph is sent to the interactive preview; consumer links are built here.
export async function loadDependencyData(rootId: string, recipes: DependencyRecipe[]) {
  const parentIds = [...parentRecipeIds(rootId, recipes)];
  const [menus, banquets, events] = await Promise.all([
    prisma.menuRolloutItem.findMany({ where: { recipeId: { in: parentIds } }, select: { id: true, recipeId: true, parBatches: true, rollout: { select: { id: true, name: true, status: true } } }, orderBy: { rollout: { name: "asc" } }, take: 301 }),
    prisma.banquetMenuItem.findMany({ where: { recipeId: { in: parentIds } }, select: { id: true, recipeId: true, orderedQty: true, unit: true, banquet: { select: { id: true, name: true, date: true, status: true } } }, orderBy: { banquet: { date: "desc" } }, take: 301 }),
    prisma.customMenuItem.findMany({ where: { recipeId: { in: parentIds } }, select: { id: true, recipeId: true, expectedOrders: true, portionQty: true, portionUnit: true, customMenu: { select: { id: true, name: true, date: true, status: true, style: true } } }, orderBy: { createdAt: "desc" }, take: 301 }),
  ]);
  const consumers: RecipeConsumer[] = [
    ...menus.map(line => ({ key: `menu:${line.id}`, recipeId: line.recipeId, name: line.rollout.name, href: `/menus/${encodeURIComponent(line.rollout.id)}`, kind: "menu" as const,
      detail: `Menu · ${line.rollout.status} · ${line.parBatches} standard batches`, quantity: line.parBatches, unit: "batches" })),
    ...banquets.map(line => ({ key: `banquet:${line.id}`, recipeId: line.recipeId, name: line.banquet.name, href: `/banquets/${encodeURIComponent(line.banquet.id)}`, kind: "banquet" as const,
      detail: `Banquet · ${line.banquet.date.toISOString().slice(0, 10)} · ${line.banquet.status} · ${line.orderedQty} ${line.unit} ordered`, quantity: line.orderedQty, unit: line.unit })),
    ...events.flatMap(line => line.recipeId ? [{ key: `event:${line.id}`, recipeId: line.recipeId, name: line.customMenu.name, href: `/custom-menus/${encodeURIComponent(line.customMenu.id)}`, kind: "menu" as const,
      detail: ["Custom menu", line.customMenu.date?.toISOString().slice(0, 10), line.customMenu.status, line.customMenu.style === "A_LA_CARTE" && line.expectedOrders ? `${preciseNum(line.expectedOrders)} orders expected` : null].filter(Boolean).join(", "), quantity: line.expectedOrders ?? 0, unit: "orders" }] : []),
  ];
  const byId = new Map(recipes.map(recipe => [recipe.id, recipe]));
  const reachable = new Set<string>();
  const queue = [rootId];
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    if (reachable.has(id)) continue;
    reachable.add(id);
    const node = byId.get(id);
    if (node) queue.push(...tagSources(node));
  }
  const tree = buildConsumerTree(rootId, recipes, consumers);
  return { recipes: recipes.filter(recipe => reachable.has(recipe.id)), consumers: { ...tree, truncated: tree.truncated || menus.length > 300 || banquets.length > 300 || events.length > 300 } };
}
