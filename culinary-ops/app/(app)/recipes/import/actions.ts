"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db/prisma";
import { requireActiveUser } from "@/lib/auth/session";
import { saveRecipeImport, type ImportResult } from "@/lib/recipes/import-save";
import { saveRecipeUpdate } from "@/lib/recipes/import-update";

export async function importRecipe(payload: unknown): Promise<ImportResult> {
  const user = await requireActiveUser("MANAGER");
  const result = await saveRecipeImport(prisma, { id: user.id, name: user.name ?? null }, payload);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function updateRecipeFromPaste(payload: unknown): Promise<ImportResult> {
  const user = await requireActiveUser("MANAGER");
  const result = await saveRecipeUpdate(prisma, { id: user.id, name: user.name ?? null }, payload);
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
