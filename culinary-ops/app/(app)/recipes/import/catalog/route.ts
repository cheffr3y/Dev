import { getCurrentUser, hasRole } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { unitLabel } from "@/lib/recipes/units";

// A plain-text list of catalog ingredient names and house recipes, to attach
// to the recipe-import GPT as a knowledge file. With exact catalog names in
// its output, most import lines match without a manual pick. Admin-only, like
// the import page; it carries names and units only (no costs or vendors).
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !hasRole(user, "ADMIN")) return new Response("Admins only.", { status: 403 });
  const [items, recipes] = await Promise.all([
    prisma.item.findMany({ select: { name: true, unit: true }, orderBy: { name: "asc" } }),
    prisma.recipe.findMany({ select: { name: true, yieldQty: true, yieldUnit: true }, orderBy: { name: "asc" } }),
  ]);
  const date = new Date().toISOString().slice(0, 10);
  const body = [
    `Recipe import catalog — exported ${date}`,
    "",
    "INGREDIENT CATALOG — use these exact names for ingredients[].name when one fits (purchase unit in brackets).",
    ...items.map((item) => `${item.name} [${unitLabel(item.unit)}]`),
    "",
    "HOUSE RECIPES — when a recipe uses one of these, list it under subRecipes with this exact name; qty is in its yield unit.",
    ...recipes.map((recipe) => `${recipe.name} [yields ${recipe.yieldQty} ${unitLabel(recipe.yieldUnit)}]`),
    "",
  ].join("\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="recipe-import-catalog-${date}.txt"`,
      "Cache-Control": "no-store",
    },
  });
}
