import type { PrismaClient } from "@prisma/client";
import { isRecipeCategory } from "./recipe-categories";

/** The history entry a merge leaves on each recipe. It isn't an editing session (see logChange). */
export const CATEGORY_MERGED = "Category merged";

export class RecipeCategoryChanged extends Error {}

/**
 * Moves every recipe in one old category to an approved one, and notes it in each recipe's history.
 * Refuses if the number of recipes isn't the number the manager agreed to. The version and last-updated
 * date stay: nothing a cook follows has changed, so printed cards are still current.
 */
export async function moveRecipeCategory(prisma: PrismaClient, { from, to, expected, user }: { from: string; to: string; expected: number; user: { id: string; name: string | null } }) {
  if (!isRecipeCategory(to) || isRecipeCategory(from)) throw new RecipeCategoryChanged("Pick a category from the approved list.");
  await prisma.$transaction(async (tx) => {
    const moved = await tx.$queryRaw<{ id: string; version: number }[]>`UPDATE "Recipe" SET "category" = ${to} WHERE "category" = ${from} RETURNING "id", "version"`;
    if (moved.length !== expected) throw new RecipeCategoryChanged(`Nothing was moved: “${from}” had ${expected} recipe${expected === 1 ? "" : "s"} when this page loaded and has ${moved.length} now. Look at the list, then try again.`);
    await tx.recipeChange.createMany({ data: moved.map(({ id, version }) => ({ recipeId: id, version, summary: CATEGORY_MERGED, detail: `Category: ${from || "(blank)"} → ${to}`, userId: user.id, userName: user.name || null })) });
  });
}
