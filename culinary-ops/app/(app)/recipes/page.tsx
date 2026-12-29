import { byproductUseSelect } from "@/lib/recipes/byproducts";
import { Drawer, DrawerButton } from "@/components/Drawer";
import { WorkspaceInspector } from "@/components/WorkspaceInspector";
import { prisma } from "@/lib/db/prisma";
import { requireUser, hasRole } from "@/lib/auth/session";
import { buildCostStatus, buildPriceGapMap, costPerYieldUnit, foodCostPct, kitchenUnitCost, num } from "@/lib/recipes/costing";
import { Button, Field, Input, LinkButton, PageHeader, Select } from "@/components/ui";
import { createRecipe } from "./actions";
import { RecipesTable, type RecipeRow } from "./RecipesTable";
import { missingAllergens, recipeProblems } from "@/lib/recipes/recipe-problems";
import { recipeCostLines } from "@/lib/recipes/cost-lines";
import { dishGapNames } from "@/lib/ingredients/ingredient-scope";
import { repeatedNames } from "@/lib/recipes/recipe-categories";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";

export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const params = await searchParams;
  const user = await requireUser();
  const canEdit = hasRole(user, "MANAGER");

  const [found, dismissals] = await Promise.all([prisma.recipe.findMany({
    include: {
      items: { include: { item: true } },
      byproductUses: byproductUseSelect, components: { select: { childId: true, quantity: true, unit: true } },
      checkDismissals: { select: { check: true, recipeName: true } },
    },
    orderBy: [{ category: "asc" }, { name: "asc" }],
  }), prisma.allergenDismissal.findMany({ select: { itemId: true, allergen: true, itemName: true, vendorId: true, sku: true } })]);
  const dismissed = Map.groupBy(dismissals, (row) => row.itemId);
  const recipes = found.map((recipe) => ({ ...recipe, items: recipe.items.map((line) => ({ ...line, item: { ...line.item, allergenDismissals: dismissed.get(line.item.id) } })) }));

  // Cost map includes nested sub-recipes (built across the whole catalog).
  const costStatus = buildCostStatus(recipes);
  // Price gaps anywhere in each recipe's tree (nested sub-recipes included):
  // its cost is only trustworthy when there are no unpriced/stale ingredients.
  const gapMap = buildPriceGapMap(
    recipes.map((r) => ({
      id: r.id,
      items: r.items.map((ri) => ({ itemId: ri.item.id, unitCost: ri.item.unitCost, priceUpdatedAt: ri.item.priceUpdatedAt, allergenReviewedAt: ri.item.allergenReviewedAt })),
      components: r.components, byproductUses: r.byproductUses,
    })),
  );

  // One entry per ingredient record used in a recipe, so the count matches Cleanup's price lists.
  const gaps = dishGapNames(recipes, recipes.map(recipe => ({ recipeId: recipe.id })));
  const itemNames = new Map(recipes.flatMap((recipe) => recipe.items.map(({ item }) => [item.id, item.name] as const)));
  const names = (ids: Iterable<string> | undefined) => [...(ids ?? [])].map((id) => itemNames.get(id) ?? "An ingredient").sort((a, b) => a.localeCompare(b));
  const repeated = repeatedNames(recipes);
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const costMap = new Map([...costStatus].map(([id, status]) => [id, status.total]));
  const rows: RecipeRow[] = recipes.map((r) => {
    const status = costStatus.get(r.id)!, gap = gapMap.get(r.id);
    const perUnit = costPerYieldUnit(status.total, r.yieldQty);
    const small = kitchenUnitCost(perUnit, r.yieldUnit);
    const problems = recipeProblems(r, byId, status, { unpriced: names(gap?.unpriced), stale: names(gap?.stale) });
    return {
      id: r.id,
      name: r.name,
      prodCode: r.prodCode,
      repeated: repeated.has(r.id) ? r.updatedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : null,
      station: r.station,
      category: r.category,
      cost: status.total,
      perUnit: small.cost,
      costUnit: small.unit,
      yieldText: `${num(r.yieldQty)} ${r.yieldUnit}`,
      menuPrice: r.menuPrice,
      // A margin is only shown for a complete cost; an estimate never reads as a food-cost %.
      fcp: status.complete ? foodCostPct(perUnit, r.menuPrice) : null,
      complete: status.complete,
      unpriced: gap?.unpriced.size ?? 0,
      stale: gap?.stale.size ?? 0,
      problems,
      allergens: problems.some((problem) => problem.key === "allergen") ? missingAllergens(r.id, byId) : [],
      madeOf: recipeCostLines(r, costMap, byId),
    };
  });

  return (
    <WorkspaceInspector>
      <RecipesTable rows={rows} gaps={{ unpriced: gaps.unpriced, stale: gaps.stale }} canEdit={canEdit}>
        <PageHeader
          title="Recipes"
          action={<><LinkButton href="/specials" variant="secondary">Cost a special</LinkButton>{canEdit && <><LinkButton href="/recipes/import" variant="secondary">Paste a recipe</LinkButton><DrawerButton drawer="new-recipe">New recipe</DrawerButton></>}</>}
        />
      </RecipesTable>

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
                <Field label="Yield qty">
                  <Input name="yieldQty" type="number" step="0.1" min="0.1" defaultValue={1} />
                </Field>
                <Field label="Yield unit">
                  <Input name="yieldUnit" defaultValue="servings" />
                </Field>
                <Field label="Menu Price ($)">
                  <Input name="menuPrice" type="number" step="0.00001" min="0" placeholder="optional" />
                </Field>
              </div>
              <Button type="submit">Create and add ingredients</Button>
            </form>
        </Drawer>
      )}
    </WorkspaceInspector>
  );
}
