import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";
import { measurementSelect } from "@/lib/ingredients/measurements";
import { PageHeader } from "@/components/ui";
import { RecipeImportWorkspace } from "./RecipeImportWorkspace";

// Admin-only: paste a recipe written by another agent (JSON, see
// docs/recipe-import.md), review how each ingredient matches the catalog,
// then create the recipe in one step.
export default async function RecipeImportPage() {
  await requireRole("ADMIN");
  const [items, recipes] = await Promise.all([
    prisma.item.findMany({ select: { id: true, name: true, unit: true, category: true, unitCost: true, ...measurementSelect }, orderBy: { name: "asc" } }),
    prisma.recipe.findMany({ select: { id: true, name: true, yieldUnit: true, yieldQty: true, prodCode: true }, orderBy: { name: "asc" } }),
  ]);
  return (
    <div>
      <PageHeader
        title="Import a recipe"
        subtitle="Paste the JSON your recipe agent wrote, check the ingredient matches, then import."
        action={<Link href="/recipes" className="text-action underline">← Recipes</Link>}
      />
      <RecipeImportWorkspace
        items={items.map((item) => ({ ...item, measurementReviewedAt: item.measurementReviewedAt?.toISOString() ?? null }))}
        recipes={recipes}
      />
    </div>
  );
}
