"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db/prisma";
import { requireActiveUser } from "@/lib/auth/session";
import { moveRecipeCategory, RecipeCategoryChanged } from "@/lib/recipes/move-recipe-category";
import { ALLERGENS } from "@/lib/recipes/allergens";
import { DIETS } from "@/lib/recipes/diet";
import { acceptSuggestions, addSuggestedTag, changeAllergens, dismissSuggestion, LabelsChanged, markLabelsChecked, setDiets, SuggestionGone, type SeenLabel, type SeenSuggestion } from "@/lib/cleanup/label-tags";
import { clearRetiredRecords, RetiredRecordsChanged } from "@/lib/cleanup/retired-records";

export type LabelReply = { ok: true } | { ok: false; error: string };

const idSchema = z.string().min(1).max(100);
const keysSchema = z.array(z.enum(ALLERGENS.map((allergen) => allergen.key))).max(ALLERGENS.length);
const seenSchema = z.object({ id: idSchema, allergens: z.string().max(300), diet: z.string().max(20) });
const dietSchema = z.enum(DIETS.map((diet) => diet.key));
const list = <T extends z.ZodType>(row: T) => z.array(row).min(1).max(2000);

async function saveLabels(save: () => Promise<void>): Promise<LabelReply> {
  try { await save(); } catch (error) {
    if (!(error instanceof LabelsChanged || error instanceof SuggestionGone)) throw error;
    revalidatePath("/", "layout");
    return { ok: false, error: error.message };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

// Tags only: none of these says anyone read a label.
export async function setLabelDiet(input: { ids: string[]; diet: string }) {
  await requireActiveUser("MANAGER");
  const { ids, diet } = z.object({ ids: list(idSchema), diet: z.union([dietSchema, z.literal("")]) }).parse(input);
  return saveLabels(() => setDiets(prisma, ids, diet || null));
}
export async function setLabelAllergens(input: { id: string; add: string[]; remove: string[] }) {
  await requireActiveUser("MANAGER");
  const { id, ...change } = z.object({ id: idSchema, add: keysSchema, remove: keysSchema }).parse(input);
  return saveLabels(() => changeAllergens(prisma, id, change));
}
export async function acceptLabelSuggestions(input: SeenSuggestion[]) {
  const user = await requireActiveUser("MANAGER");
  const rows = list(seenSchema.extend({ suggested: z.object({ diet: dietSchema.nullable(), allergens: keysSchema }) })).parse(input);
  return saveLabels(() => acceptSuggestions(prisma, rows, user));
}
// One suggested tag on one ingredient, from the recipe, event and packet pages.
const allergenSchema = z.enum(ALLERGENS.map((allergen) => allergen.key));
export async function addAllergenTag(input: { itemId: string; allergen: string }) {
  const user = await requireActiveUser("MANAGER");
  const tag = z.object({ itemId: idSchema, allergen: allergenSchema }).parse(input);
  return saveLabels(() => addSuggestedTag(prisma, { ...tag, user }));
}
export async function dismissAllergenTag(input: { itemId: string; allergen: string; reason: string }): Promise<LabelReply> {
  const user = await requireActiveUser("MANAGER");
  const tag = z.object({ itemId: idSchema, allergen: allergenSchema, reason: z.string().trim().max(300) }).parse(input);
  if (tag.reason.length < 3) return { ok: false, error: "Say why it doesn't apply, e.g. “Label read: no egg”." };
  return saveLabels(() => dismissSuggestion(prisma, { ...tag, user }));
}
// The label check itself. The page asks first and lists every ingredient with its tags.
export async function markChecked(input: SeenLabel[]) {
  await requireActiveUser("MANAGER");
  const rows = list(seenSchema).parse(input);
  return saveLabels(() => markLabelsChecked(prisma, rows));
}

const categorySchema = z.object({ from: z.string().trim().min(1).max(100), to: z.string().trim().min(1).max(100) });

// Move every ingredient in one category into another ("Spices" → "Spices &
// Seasonings"). Only ingredients that are in `from` right now are moved.
export async function moveIngredientCategory(formData: FormData) {
  await requireActiveUser("MANAGER");
  const { from, to } = categorySchema.parse({ from: formData.get("from"), to: formData.get("to") });
  if (from === to) redirect("/cleanup#duplicates");
  const { count } = await prisma.item.updateMany({ where: { category: from }, data: { category: to } });
  revalidatePath("/", "layout");
  redirect(`/cleanup?${new URLSearchParams({ moved: String(count), from, to })}#duplicates`);
}

const recipeCategorySchema = z.object({ from: z.string().max(200), to: z.string().min(1).max(100), expected: z.number().int().positive().max(100000) });

// Move every recipe in an old category into an approved one. The page names the recipes and asks first.
export async function mergeRecipeCategory(input: { from: string; to: string; expected: number }): Promise<LabelReply> {
  const user = await requireActiveUser("MANAGER");
  const move = recipeCategorySchema.parse(input);
  try { await moveRecipeCategory(prisma, { ...move, user }); } catch (error) {
    if (!(error instanceof RecipeCategoryChanged)) throw error;
    revalidatePath("/", "layout");
    return { ok: false, error: error.message };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const clearSchema = z.object({ inventory: z.coerce.number().int().min(0), guides: z.coerce.number().int().min(0), lines: z.coerce.number().int().min(0) });

// Roadmap 3.6 (Jeff, 2026-11-29): after downloading the CSV, clear the retired
// Inventory and Order Guide rows. Refuses if the rows changed since the page loaded.
export async function clearOldInventoryRecords(formData: FormData) {
  await requireActiveUser("ADMIN");
  const expected = clearSchema.parse({ inventory: formData.get("inventory"), guides: formData.get("guides"), lines: formData.get("lines") });
  let cleared: number;
  try {
    const result = await clearRetiredRecords(prisma, expected);
    cleared = result.inventory + result.guides + result.lines;
  } catch (error) {
    if (error instanceof RetiredRecordsChanged) redirect("/cleanup?oldRecords=changed#old-records");
    throw error;
  }
  revalidatePath("/", "layout");
  redirect(`/cleanup?oldRecords=cleared&count=${cleared}#old-records`);
}
