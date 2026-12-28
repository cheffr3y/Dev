import { Drawer, DrawerButton } from "@/components/Drawer";
import { WorkspaceInspector } from "@/components/WorkspaceInspector";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { buildCostStatus, buildPriceGapMap, costPerYieldUnit, costUnitLabel, foodCostPct } from "@/lib/recipes/costing";
import { Button, Field, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { createRecipe } from "./actions";
import { RecipesTable } from "./RecipesTable";
import { dishGapNames } from "@/lib/ingredients/ingredient-scope";
import { repeatedNames } from "@/lib/recipes/recipe-categories";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";

export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");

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

  // One entry per ingredient record used in a recipe, so the count matches Cleanup's price lists.
  const gaps = dishGapNames(recipes, recipes.map(recipe => ({ recipeId: recipe.id })));
  const repeated = repeatedNames(recipes);
  const rows = recipes.map((r) => {
    const status = costStatus.get(r.id)!;
    const cost = status.total;
    const perUnit = costPerYieldUnit(cost, r.yieldQty);
    const gap = gapMap.get(r.id);
    return {
      id: r.id,
      name: r.name,
      prodCode: r.prodCode,
      repeated: repeated.has(r.id) ? r.updatedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : null,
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
      unpriced: gap?.unpriced.size ?? 0,
      stale: gap?.stale.size ?? 0,
    };
  });

  return (
    <WorkspaceInspector><div>
      <PageHeader
        title="Recipes & Builds"
        subtitle="Standardized recipes with ingredient costing and margins."
        action={<><LinkButton href="/specials" variant="secondary">Cost a special</LinkButton>{canEdit && <><LinkButton href="/recipes/import" variant="secondary">Paste a recipe</LinkButton><DrawerButton drawer="new-recipe">+ New Recipe</DrawerButton></>}</>}
      />

      {canEdit && (
        <Drawer id="new-recipe" title="New recipe" openOnLoad={params.new === "1"}>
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
        </Drawer>
      )}

      <RecipesTable rows={rows} gaps={{ unpriced: gaps.unpriced, stale: gaps.stale }} />

      <p className="mt-3 text-xs text-zinc-500">
        Food cost % targets: <span className="text-good-600">≤30% good</span> ·{" "}
        <span className="text-watch-700">30–38% watch</span> · <span className="text-safety-600">&gt;38% high</span>
      </p>
    </div></WorkspaceInspector>
  );
}
