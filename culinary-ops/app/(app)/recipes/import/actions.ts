"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireRole } from "@/lib/auth/session";
import { generateProdCode } from "@/lib/prep/prep";
import { measurementSelect } from "@/lib/ingredients/measurements";
import { INGREDIENT_CATEGORIES } from "@/lib/ingredients/ingredient-fields";
import { RECIPE_CATEGORIES } from "@/lib/ingredients/categories";
import { serializeAllergens } from "@/lib/recipes/allergens";
import { canonicalUnit, unitLabel } from "@/lib/recipes/units";
import {
  lineDecisionSchema, lineUnitWorks, mergeLines, methodText, parseRecipeImport, recipeNotes,
  type LineDecision,
} from "@/lib/recipes/recipe-import";

const payloadSchema = z.object({
  pasted: z.string().min(1).max(200_000),
  category: z.string().trim().min(1),
  lines: z.array(lineDecisionSchema),
  // One entry per sub-recipe in the paste: the existing recipe to use, or null to leave it out.
  subRecipes: z.array(z.string().min(1).nullable()),
});

export type RecipeImportPayload = z.infer<typeof payloadSchema>;
export type RecipeImportResult = { ok: true; recipeId: string } | { ok: false; errors: string[] };

// Admin-only for now. The browser has already parsed and matched the paste;
// everything is parsed and checked again here, then written in one
// transaction so a failure leaves no half-imported recipe or stray ingredient.
export async function importRecipe(input: RecipeImportPayload): Promise<RecipeImportResult> {
  const user = await requireRole("ADMIN");
  const payloadResult = payloadSchema.safeParse(input);
  if (!payloadResult.success) return { ok: false, errors: ["The review form was incomplete. Reload the page and paste again."] };
  const payload = payloadResult.data;
  const parsed = parseRecipeImport(payload.pasted);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const recipe = parsed.recipe;
  if (payload.lines.length !== recipe.ingredients.length || payload.subRecipes.length !== recipe.subRecipes.length) {
    return { ok: false, errors: ["The review doesn't line up with the pasted recipe. Paste it again."] };
  }
  if (!RECIPE_CATEGORIES.includes(payload.category)) return { ok: false, errors: [`Pick a recipe category from the list.`] };

  const errors: string[] = [];
  const decisions = payload.lines;
  for (const [index, decision] of decisions.entries()) {
    if (decision.action === "create" && !INGREDIENT_CATEGORIES.includes(decision.category)) {
      errors.push(`${recipe.ingredients[index].name}: pick an ingredient category from the list.`);
    }
  }
  if (decisions.every((d) => d.action === "skip") && payload.subRecipes.every((id) => id == null)) {
    errors.push("Every ingredient is skipped. Match or create at least one.");
  }

  const matchedIds = [...new Set(decisions.flatMap((d) => d.action === "match" ? [d.itemId] : []))];
  const items = await prisma.item.findMany({ where: { id: { in: matchedIds } }, select: { id: true, name: true, unit: true, ...measurementSelect } });
  const itemById = new Map(items.map((item) => [item.id, item]));
  for (const [index, decision] of decisions.entries()) {
    if (decision.action !== "match") continue;
    const item = itemById.get(decision.itemId);
    const source = recipe.ingredients[index].name;
    if (!item) errors.push(`${source}: the matched ingredient no longer exists. Pick another.`);
    else if (!lineUnitWorks(decision.unit, item)) errors.push(`${source}: ${unitLabel(decision.unit)} doesn't convert to ${item.name}'s purchase unit (${item.unit}). Pick a unit that does, or fix the ingredient's measurements first.`);
  }
  for (const [index, decision] of decisions.entries()) {
    if (decision.action !== "create") continue;
    if (!lineUnitWorks(decision.unit, { id: "", name: decision.name, unit: canonicalUnit(decision.purchaseUnit) })) {
      errors.push(`${recipe.ingredients[index].name}: the recipe unit ${unitLabel(decision.unit)} doesn't convert to the new ingredient's purchase unit ${unitLabel(decision.purchaseUnit)}.`);
    }
  }

  const newKey = (name: string) => `new:${name.trim().toLowerCase()}`;
  const keyFor = (decision: Exclude<LineDecision, { action: "skip" }>) => decision.action === "match" ? decision.itemId : newKey(decision.name);
  const merged = mergeLines(recipe.ingredients, decisions, keyFor);
  errors.push(...merged.errors);

  const childIds = payload.subRecipes.filter((id): id is string => id != null);
  if (new Set(childIds).size !== childIds.length) errors.push("The same existing recipe is picked for two sub-recipes. Pick it once.");
  const children = await prisma.recipe.findMany({ where: { id: { in: childIds } }, select: { id: true, name: true } });
  if (children.length !== new Set(childIds).size) errors.push("A picked sub-recipe no longer exists. Pick another.");

  // New ingredients: one per distinct name, and never a second copy of a name already in the catalog.
  const creates = new Map<string, Extract<LineDecision, { action: "create" }>>();
  for (const decision of decisions) if (decision.action === "create" && !creates.has(newKey(decision.name))) creates.set(newKey(decision.name), decision);
  if (creates.size) {
    const names = [...creates.values()].map((d) => d.name.trim());
    const clashes = await prisma.item.findMany({ where: { name: { in: names, mode: "insensitive" } }, select: { name: true } });
    for (const clash of clashes) errors.push(`An ingredient named "${clash.name}" already exists. Match to it instead of creating a new one.`);
  }
  if (errors.length) return { ok: false, errors };

  const created = await prisma.$transaction(async (tx) => {
    const newItemIds = new Map<string, string>();
    for (const [key, decision] of creates) {
      // Unpriced on purpose: it shows up in Cleanup until someone enters a real cost.
      const item = await tx.item.create({ data: { name: decision.name.trim(), category: decision.category, unit: canonicalUnit(decision.purchaseUnit), unitCost: 0 } });
      newItemIds.set(key, item.id);
    }
    const existingCodes = await tx.recipe.findMany({ select: { prodCode: true } });
    const prodCode = generateProdCode(recipe.name, new Set(existingCodes.map((r) => r.prodCode)));
    const saved = await tx.recipe.create({
      data: {
        name: recipe.name,
        category: payload.category,
        station: recipe.station,
        yieldQty: recipe.yield.qty,
        yieldUnit: canonicalUnit(recipe.yield.unit),
        menuPrice: recipe.menuPrice,
        instructions: methodText(recipe.method, recipeNotes(recipe)),
        prepMinutes: recipe.prepMinutes,
        cookMinutes: recipe.cookMinutes,
        productionPersonMinutes: recipe.productionPersonMinutes,
        holdLifeDays: recipe.holdLifeDays,
        shelfLife: recipe.shelfLife,
        storage: recipe.storage,
        criticalNotes: recipe.criticalNotes,
        allergens: serializeAllergens(recipe.allergens) || null,
        prodCode,
      },
    });
    await tx.recipeItem.createMany({
      data: merged.lines.map((line) => ({
        recipeId: saved.id,
        itemId: newItemIds.get(line.key) ?? line.key,
        quantity: line.quantity,
        unit: line.unit,
        note: line.note,
        groupName: line.groupName,
        sortOrder: line.sortOrder,
      })),
    });
    const components = recipe.subRecipes.flatMap((sub, index) => {
      const childId = payload.subRecipes[index];
      return childId ? [{ parentId: saved.id, childId, quantity: sub.qty, unit: canonicalUnit(sub.unit), note: sub.note }] : [];
    });
    if (components.length) await tx.recipeComponent.createMany({ data: components });

    const skipped = recipe.ingredients.filter((_, i) => decisions[i].action === "skip").map((i) => i.name);
    const skippedSubs = recipe.subRecipes.filter((_, i) => payload.subRecipes[i] == null).map((s) => s.name);
    const detail = [
      `Production code: ${prodCode}`,
      `${merged.lines.length} ingredient line${merged.lines.length === 1 ? "" : "s"}${components.length ? `, ${components.length} sub-recipe${components.length === 1 ? "" : "s"}` : ""}`,
      creates.size ? `New unpriced ingredients: ${[...creates.values()].map((d) => d.name.trim()).join(", ")}` : "",
      skipped.length ? `Skipped ingredients: ${skipped.join(", ")}` : "",
      skippedSubs.length ? `Skipped sub-recipes: ${skippedSubs.join(", ")}` : "",
    ].filter(Boolean).join("\n");
    await tx.recipeChange.create({ data: { recipeId: saved.id, summary: "Recipe imported", detail, version: saved.version, userId: user.id, userName: user.name || null } });
    return saved;
  });

  revalidatePath("/", "layout");
  return { ok: true, recipeId: created.id };
}
