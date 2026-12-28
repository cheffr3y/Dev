import { byproductUseSelect } from "@/lib/recipes/byproducts";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";
import { measurementSelect } from "@/lib/ingredients/measurements";
import { effectiveAllergens } from "@/lib/recipes/allergens";
import { buildCostStatus } from "@/lib/recipes/costing";
import { ImportWorkspace } from "./ImportWorkspace";

export default async function ImportRecipePage() {
  await requireRole("MANAGER");
  const [items, recipes, matches] = await Promise.all([
    prisma.item.findMany({ select: { id: true, name: true, category: true, unit: true, unitCost: true, allergens: true, ...measurementSelect }, orderBy: { name: "asc" } }),
    prisma.recipe.findMany({ select: { id: true, name: true, category: true, yieldQty: true, yieldUnit: true, allergens: true,
      items: { select: { quantity: true, unit: true, item: { select: { name: true, allergens: true, unit: true, unitCost: true, ...measurementSelect } } } },
      byproductUses: byproductUseSelect, components: { select: { childId: true, quantity: true, unit: true } } }, orderBy: { name: "asc" } }),
    prisma.recipeImportMatch.findMany({ select: { key: true, itemId: true, recipeId: true } }),
  ]);
  const byId = new Map(recipes.map(recipe => [recipe.id, recipe])), costs = buildCostStatus(recipes);
  return <div>
    <Link href="/recipes" className="mb-4 inline-block text-sm text-action hover:underline">Back to recipes</Link>
    <PageHeader title="Paste a recipe" subtitle="Copy a recipe from ChatGPT, paste it here, check the matches, save." />
    <ImportWorkspace items={items}
      recipes={recipes.map(({ id, name, category, yieldQty, yieldUnit }) => ({ id, name, category, yieldQty, yieldUnit, allergens: effectiveAllergens(id, byId).join(","), cost: costs.get(id)?.total ?? 0, complete: costs.get(id)?.complete ?? false }))}
      remembered={matches.map(match => [match.key, match.itemId ? `item:${match.itemId}` : `recipe:${match.recipeId}`])} />
  </div>;
}
