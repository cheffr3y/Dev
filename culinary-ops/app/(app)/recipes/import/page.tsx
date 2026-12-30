import { byproductUseSelect } from "@/lib/recipes/byproducts";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";
import { measurementSelect } from "@/lib/ingredients/measurements";
import { effectiveAllergens } from "@/lib/recipes/allergens";
import { buildCostStatus } from "@/lib/recipes/costing";
import { loadCurrentRecipe } from "@/lib/recipes/import-update";
import { ImportWorkspace } from "./ImportWorkspace";

// ?update=<recipe id> turns the paste into a change to that recipe instead of a new one.
export default async function ImportRecipePage({ searchParams }: { searchParams: Promise<{ update?: string | string[] }> }) {
  await requireRole("MANAGER");
  const { update } = await searchParams, updateId = typeof update === "string" ? update : null;
  const [items, recipes, matches, current] = await Promise.all([
    prisma.item.findMany({ select: { id: true, name: true, category: true, unit: true, unitCost: true, allergens: true, ...measurementSelect }, orderBy: { name: "asc" } }),
    prisma.recipe.findMany({ select: { id: true, name: true, category: true, yieldQty: true, yieldUnit: true, allergens: true,
      items: { select: { quantity: true, unit: true, item: { select: { name: true, allergens: true, unit: true, unitCost: true, ...measurementSelect } } } },
      byproductUses: byproductUseSelect, components: { select: { childId: true, quantity: true, unit: true } } }, orderBy: { name: "asc" } }),
    prisma.recipeImportMatch.findMany({ select: { key: true, itemId: true, recipeId: true } }),
    updateId ? loadCurrentRecipe(prisma, updateId) : null,
  ]);
  if (updateId && !current) notFound();
  const byId = new Map(recipes.map(recipe => [recipe.id, recipe])), costs = buildCostStatus(recipes);
  return <div>
    <Link href={current ? `/recipes/${current.id}` : "/recipes"} className="mb-4 inline-block text-sm text-action hover:underline">Back to {current ? current.name : "recipes"}</Link>
    {current ? <PageHeader title={`Update ${current.name}`} subtitle="Paste the new version of the whole recipe. You'll see what changes before anything is saved." />
      : <PageHeader title="Paste a recipe" subtitle="Copy a recipe from ChatGPT, paste it here, check the matches, save." />}
    <ImportWorkspace items={items} current={current}
      recipes={recipes.map(({ id, name, category, yieldQty, yieldUnit }) => ({ id, name, category, yieldQty, yieldUnit, allergens: effectiveAllergens(id, byId).join(","), cost: costs.get(id)?.total ?? 0, complete: costs.get(id)?.complete ?? false }))}
      remembered={matches.map(match => [match.key, match.itemId ? `item:${match.itemId}` : `recipe:${match.recipeId}`])} />
  </div>;
}
