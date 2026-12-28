import { Prisma, type PrismaClient } from "@prisma/client";
import { generateProdCode } from "../prep/prep";
import { PROMOTED_CATEGORY } from "./recipe-categories";
import { specialCostingSchema } from "./special-costing";
import { planSpecialPromotion } from "./special-promotion";

export type PromotionResult = { ok: true; recipeId: string; created: number } | { ok: false; error: string };

// Roadmap 4.5: create the special's recipes in one transaction. Only the special's owner, only its saved
// revision, and only once: a repeat (double click, lost response) returns the recipe already created.
export async function promoteSpecialCosting(db: PrismaClient, user: { id: string; name: string }, id: string, revision: number): Promise<PromotionResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const special = await tx.specialCosting.findUnique({ where: { id } });
        if (!special || special.userId !== user.id) return { ok: false as const, error: "Save this special before promoting it." };
        if (special.promotedRecipeId) return { ok: true as const, recipeId: special.promotedRecipeId, created: 0 };
        if (special.revision !== revision) return { ok: false as const, error: "This special changed since it was saved. Reload it, then promote." };
        const draft = specialCostingSchema.safeParse(special.payload);
        if (!draft.success) return { ok: false as const, error: "This special has incomplete lines. Fix and save it first." };
        const [items, recipes] = await Promise.all([
          tx.item.findMany({ select: { id: true, name: true } }),
          tx.recipe.findMany({ select: { id: true, name: true, prodCode: true } }),
        ]);
        const plan = planSpecialPromotion(draft.data, { items, recipes });
        if (!plan.ok) return { ok: false as const, error: plan.problems.join(" ") };
        const taken = new Set(recipes.map(recipe => recipe.prodCode)), created = new Map<string, string>();
        for (const recipe of plan.recipes) {
          const prodCode = generateProdCode(recipe.name, taken); taken.add(prodCode);
          const row = await tx.recipe.create({ data: {
            name: recipe.name, category: PROMOTED_CATEGORY, yieldQty: recipe.yieldQty, yieldUnit: recipe.yieldUnit, menuPrice: recipe.menuPrice, prodCode,
            items: { create: recipe.items.map(line => ({ itemId: line.itemId, quantity: line.quantity, unit: line.unit })) },
          } });
          if (recipe.components.length) await tx.recipeComponent.createMany({ data: recipe.components.map(line => ({
            parentId: row.id, childId: line.child.kind === "new" ? created.get(line.child.id)! : line.child.id, quantity: line.quantity, unit: line.unit })) });
          await tx.recipeChange.create({ data: { recipeId: row.id, summary: "Created from a special", detail: `Promoted from the special "${special.name}". Production code: ${prodCode}`, userId: user.id, userName: user.name } });
          created.set(recipe.tempId, row.id);
        }
        const recipeId = created.get(plan.recipes.at(-1)!.tempId)!;
        await tx.specialCosting.update({ where: { id }, data: { promotedRecipeId: recipeId, promotedAt: new Date() } });
        return { ok: true as const, recipeId, created: plan.recipes.length };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code) && attempt < 2) continue;
      throw error;
    }
  }
  return { ok: false, error: "The catalog is busy. Try promoting again." };
}
