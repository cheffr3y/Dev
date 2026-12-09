import Link from "next/link";
import { WorkspaceInspector } from "@/components/WorkspaceInspector";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { buildCostStatus, buildPriceGapMap, costPerYieldUnit, costUnitLabel, foodCostPct } from "@/lib/recipes/costing";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { createRecipe } from "./actions";
import { RecipesTable } from "./RecipesTable";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";

export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");
  const canImport = hasRole(user, "ADMIN");

  const recipes = await prisma.recipe.findMany({
    include: {
      items: { include: { item: true } },
      components: { select: { childId: true, quantity: true, unit: true } },
    },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });

  // Cost map includes nested sub-recipes (built across the whole catalog).
  const costStatus = buildCostStatus(recipes);
  // Price gaps anywhere in each recipe's tree (nested sub-recipes included) —
  // its cost is only trustworthy when there are no unpriced/stale ingredients.
  const gapMap = buildPriceGapMap(
    recipes.map((r) => ({
      id: r.id,
      items: r.items.map((ri) => ({ itemId: ri.item.id, unitCost: ri.item.unitCost, priceUpdatedAt: ri.item.priceUpdatedAt, allergenReviewedAt: ri.item.allergenReviewedAt })),
      components: r.components,
    })),
  );

  const nameByItemId = new Map(recipes.flatMap(recipe => recipe.items.map(({ item }) => [item.id, item.name] as const)));
  const rows = recipes.map((r) => {
    const status = costStatus.get(r.id)!;
    const cost = status.total;
    const perUnit = costPerYieldUnit(cost, r.yieldQty);
    const gap = gapMap.get(r.id);
    return {
      id: r.id,
      name: r.name,
      station: r.station,
      category: r.category,
      cost,
      perUnit,
      costUnit: costUnitLabel(r.yieldUnit),
      menuPrice: r.menuPrice,
      // A margin is only shown for a complete cost; an estimate never reads as a food-cost %.
      fcp: status.complete ? foodCostPct(perUnit, r.menuPrice) : null,
      complete: status.complete,
      blockers: status.blockers,
      unpricedNames: [...(gap?.unpriced ?? [])].map(id => nameByItemId.get(id) ?? id),
      staleNames: [...(gap?.stale ?? [])].map(id => nameByItemId.get(id) ?? id),
      unpriced: gap?.unpriced.size ?? 0,
      stale: gap?.stale.size ?? 0,
    };
  });

  return (
    <WorkspaceInspector><div>
      <PageHeader
        title="Recipes & Builds"
        subtitle="Standardized recipes with ingredient costing and margins."
        action={<span className="flex flex-wrap gap-4">
          {canImport && <Link href="/recipes/import" className="text-action underline">Import recipe</Link>}
          <Link href="/specials" className="text-action underline">Cost a special →</Link>
        </span>}
      />

      {canEdit && (
        <details id="new-recipe" className="mb-5 scroll-mt-20" open={params.new === "1"}>
          <summary className="cursor-pointer text-sm font-medium text-action">+ New recipe</summary>
          <Card className="mt-2 p-4">
            <form action={createRecipe} className="space-y-3">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                <Field label="Name">
                  <Input name="name" required placeholder="Spaghetti Carbonara" />
                </Field>
                <Field label="Category">
                  <Select name="category" defaultValue="Entrée">
                    {RECIPE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Station">
                  <Input name="station" placeholder="Pasta, Grill, Bar…" />
                </Field>
                <Field label="Yield Qty">
                  <Input name="yieldQty" type="number" step="0.1" min="0.1" defaultValue={1} />
                </Field>
                <Field label="Yield Unit">
                  <Input name="yieldUnit" defaultValue="servings" />
                </Field>
                <Field label="Menu Price ($)">
                  <Input name="menuPrice" type="number" step="0.00001" min="0" placeholder="optional" />
                </Field>
              </div>
              <Button type="submit">Create & add ingredients →</Button>
            </form>
          </Card>
        </details>
      )}

      <RecipesTable rows={rows} />

      <p className="mt-3 text-xs text-zinc-400">
        Food cost % targets: <span className="text-good-600">≤30% good</span> ·{" "}
        <span className="text-watch-600">30–38% watch</span> · <span className="text-safety-600">&gt;38% high</span>
      </p>
    </div></WorkspaceInspector>
  );
}
