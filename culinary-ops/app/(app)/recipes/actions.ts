"use server";

import { recipePurchaseQuantity } from "@/lib/ingredients/measurements";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireRole, requireActiveUser, type AppUser } from "@/lib/auth/session";
import { money } from "@/lib/recipes/costing";
import { unitLabel } from "@/lib/recipes/units";
import { generateProdCode } from "@/lib/prep/prep";
import { allergenLabels, parseAllergens, serializeAllergens } from "@/lib/recipes/allergens";
import { parseDiet } from "@/lib/recipes/diet";
import { CATEGORY_MERGED } from "@/lib/recipes/move-recipe-category";
import { categoryToSave, isRecipeCategory } from "@/lib/recipes/recipe-categories";

const recipeSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  category: z.string().trim().min(1).default("Other"),
  station: z.string().trim().optional(),
  yieldQty: z.coerce.number().positive().default(1),
  yieldUnit: z.string().trim().min(1).default("servings"),
  menuPrice: z.coerce.number().min(0).optional(),
  instructions: z.string().trim().optional(),
  prepMinutes: z.coerce.number().int().min(0).optional(),
  cookMinutes: z.coerce.number().int().min(0).optional(),
  productionPersonMinutes: z.coerce.number().min(0).optional(),
  shelfLife: z.string().trim().optional(),
  storage: z.string().trim().optional(),
  allergens: z.string().trim().optional(),
  criticalNotes: z.string().trim().optional(),
  holdLifeDays: z.coerce.number().int().min(0).optional(),
});

// Method steps are submitted as repeated `step` fields by the inline editor;
// fall back to a single `instructions` textarea for the quick-create form.
function readInstructions(formData: FormData): string | undefined {
  const steps = formData
    .getAll("step")
    .map((s) => String(s).trim())
    .filter(Boolean);
  if (steps.length > 0) return steps.join("\n");
  const raw = formData.get("instructions");
  return raw ? String(raw) : undefined;
}

// Allergens post as repeated `allergen` checkboxes (canonical keys). Inherited
// ones are disabled in the UI and never submitted, so this captures only the
// recipe's own selections. Falls back to a legacy `allergens` string field.
function readAllergens(formData: FormData): string | undefined {
  const boxes = formData.getAll("allergen").map((s) => String(s));
  if (boxes.length > 0) return serializeAllergens(boxes) || undefined;
  const legacy = formData.get("allergens");
  return legacy ? serializeAllergens(parseAllergens(String(legacy))) || undefined : undefined;
}

function parseRecipe(formData: FormData) {
  const d = recipeSchema.parse({
    name: formData.get("name"),
    category: formData.get("category") || "Other",
    station: formData.get("station") || undefined,
    yieldQty: formData.get("yieldQty") || 1,
    yieldUnit: formData.get("yieldUnit") || "servings",
    menuPrice: formData.get("menuPrice") || undefined,
    instructions: readInstructions(formData),
    prepMinutes: formData.get("prepMinutes") || undefined,
    cookMinutes: formData.get("cookMinutes") || undefined,
    productionPersonMinutes: formData.get("productionPersonMinutes") || undefined,
    shelfLife: formData.get("shelfLife") || undefined,
    storage: formData.get("storage") || undefined,
    allergens: readAllergens(formData),
    criticalNotes: formData.get("criticalNotes") || undefined,
    holdLifeDays: formData.get("holdLifeDays") || undefined,
  });
  return {
    name: d.name,
    category: d.category,
    station: d.station || null,
    yieldQty: d.yieldQty,
    yieldUnit: d.yieldUnit,
    menuPrice: d.menuPrice ?? null,
    instructions: d.instructions || null,
    prepMinutes: d.prepMinutes ?? null,
    cookMinutes: d.cookMinutes ?? null,
    productionPersonMinutes: d.productionPersonMinutes ?? null,
    shelfLife: d.shelfLife || null,
    storage: d.storage || null,
    allergens: d.allergens || null,
    criticalNotes: d.criticalNotes || null,
    holdLifeDays: d.holdLifeDays ?? null,
  };
}

// --- Changelog -----------------------------------------------------------

// Edits by the same user landing within this window count as one editing
// session → one recipe version. A new session bumps Recipe.version.
const SESSION_WINDOW_MS = 30 * 60 * 1000;

async function logChange(
  recipeId: string,
  user: AppUser,
  summary: string,
  detail?: string,
) {
  await prisma.$transaction(async (tx) => {
    const recipe = await tx.recipe.findUnique({
      where: { id: recipeId },
      select: { version: true },
    });
    if (!recipe) return;
    const last = await tx.recipeChange.findFirst({
      // A category merge doesn't start a session: the next real edit still gets its own version.
      where: { recipeId, summary: { not: CATEGORY_MERGED } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, userId: true },
    });
    const sameSession =
      last != null &&
      last.userId === user.id &&
      Date.now() - last.createdAt.getTime() <= SESSION_WINDOW_MS;
    // First-ever entry (recipe creation) stays at the initial version.
    const version = last == null || sameSession ? recipe.version : recipe.version + 1;
    // Always touch the recipe so updatedAt (printed on cards) tracks
    // ingredient/sub-recipe edits, not just detail-form saves.
    await tx.recipe.update({ where: { id: recipeId }, data: { version } });
    await tx.recipeChange.create({
      data: {
        recipeId,
        summary,
        detail: detail || null,
        version,
        userId: user.id,
        userName: user.name || null,
      },
    });
  });
}

// Human-readable labels + formatters for the fields we diff on save.
const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  category: "Category",
  station: "Station",
  yieldQty: "Yield qty",
  yieldUnit: "Yield unit",
  menuPrice: "Menu price",
  instructions: "Method",
  prepMinutes: "Prep time",
  cookMinutes: "Cook time",
  productionPersonMinutes: "Production person-minutes",
  shelfLife: "Shelf life",
  storage: "Storage",
  allergens: "Allergens",
  criticalNotes: "Critical notes",
  holdLifeDays: "Hold life (days)",
  dietOverride: "Diet set by hand",
  dietOverrideNote: "Diet note",
};

function fmt(field: string, v: unknown): string {
  if (v == null || v === "") return "—";
  if (field === "menuPrice") return money(Number(v), 5);
  if (field === "instructions") {
    const n = String(v).split(/\r?\n/).filter((s) => s.trim()).length;
    return `${n} step${n === 1 ? "" : "s"}`;
  }
  if (field === "allergens") {
    return allergenLabels(parseAllergens(String(v))) || "—";
  }
  // Multi-line free-text fields read better as one line in the changelog diff.
  if (field === "storage" || field === "criticalNotes") {
    return String(v).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join(" · ");
  }
  return String(v);
}

// Compare the saved data against the previous row and describe what changed.
function diffRecipe(prev: Record<string, unknown>, next: Record<string, unknown>): string[] {
  const lines: string[] = [];
  for (const key of Object.keys(FIELD_LABELS)) {
    if (!(key in next)) continue; // field not on this form; unchanged
    const a = prev[key] ?? null;
    const b = next[key] ?? null;
    if (key === "instructions") {
      if ((a ?? "") !== (b ?? "")) lines.push(`${FIELD_LABELS[key]} updated`);
      continue;
    }
    if (a !== b) lines.push(`${FIELD_LABELS[key]}: ${fmt(key, a)} → ${fmt(key, b)}`);
  }
  return lines;
}

// --- Recipe CRUD ---------------------------------------------------------

export async function createRecipe(formData: FormData) {
  const user = await requireRole("MANAGER");
  const data = parseRecipe(formData);
  if (!isRecipeCategory(data.category)) throw new Error("Pick a category from the list.");
  // Auto-generate the 3-char production code (hands-off; ban O/I/L; unique).
  const existing = await prisma.recipe.findMany({ select: { prodCode: true } });
  const prodCode = generateProdCode(data.name, new Set(existing.map((r) => r.prodCode)));
  const recipe = await prisma.recipe.create({ data: { ...data, prodCode } });
  await logChange(recipe.id, user, "Recipe created", `Production code: ${prodCode}`);
  revalidatePath("/");
  revalidatePath("/recipes");
  redirect(`/recipes/${recipe.id}?edit=1`);
}

export async function updateRecipe(formData: FormData) {
  const user = await requireRole("MANAGER");
  const id = String(formData.get("id"));
  const prev = await prisma.recipe.findUnique({ where: { id } });
  const data: ReturnType<typeof parseRecipe> & { dietOverride?: string | null; dietOverrideNote?: string | null } = parseRecipe(formData);
  data.category = categoryToSave(data.category, prev?.category);
  // Only forms that show the dietary section post it; others leave it alone.
  if (formData.has("dietOverride")) {
    const dietOverride = parseDiet(String(formData.get("dietOverride") ?? ""));
    const note = String(formData.get("dietOverrideNote") ?? "").trim().slice(0, 500);
    if (dietOverride && !note) throw new Error("Add a short note saying why the diet is set by hand (for example, \"buns confirmed vegan with supplier\"), then save again.");
    data.dietOverride = dietOverride;
    data.dietOverrideNote = dietOverride ? note : null;
  }
  await prisma.recipe.update({ where: { id }, data });

  if (prev) {
    const changes = diffRecipe(prev as Record<string, unknown>, data as Record<string, unknown>);
    if (changes.length > 0) {
      await logChange(id, user, "Edited details", changes.join("\n"));
    }
  }
  revalidatePath("/");
  revalidatePath(`/recipes/${id}`);
}

export async function deleteRecipe(formData: FormData) {
  await requireRole("MANAGER");
  const id = String(formData.get("id"));

  // The schema deliberately RESTRICTs deleting a recipe that's part of
  // operational/historical truth (production ledger, event/banquet plans, or
  // another recipe's build). Count those references up front and surface a
  // clear message instead of letting the Postgres FK violation crash the
  // request. Ingredients, changelog, and this recipe's own sub-recipe links
  // cascade away on their own.
  const [prepLines, productionBatches, eventItems, banquetItems, usedIn, rolloutItems, festivalItems, toGoItems] = await Promise.all([
    prisma.prepOrderLine.count({ where: { recipeId: id } }),
    prisma.productionBatch.count({ where: { recipeId: id } }),
    prisma.eventMenuItem.count({ where: { recipeId: id } }),
    prisma.banquetMenuItem.count({ where: { recipeId: id } }),
    prisma.recipeComponent.count({ where: { childId: id } }),
    prisma.menuRolloutItem.count({ where: { recipeId: id } }),
    prisma.festivalMenuItem.count({ where: { recipeId: id } }),
    prisma.toGoRollupItem.count({ where: { recipeId: id } }),
  ]);

  const plural = (n: number, one: string, many = `${one}s`) =>
    `${n} ${n === 1 ? one : many}`;
  const blockers: string[] = [];
  if (prepLines) blockers.push(plural(prepLines, "prep order line"));
  if (productionBatches) blockers.push(plural(productionBatches, "production batch", "production batches"));
  if (eventItems) blockers.push(plural(eventItems, "event"));
  if (banquetItems) blockers.push(plural(banquetItems, "banquet"));
  if (rolloutItems) blockers.push(plural(rolloutItems, "menu rollout"));
  if (festivalItems) blockers.push(plural(festivalItems, "festival"));
  if (toGoItems) blockers.push(plural(toGoItems, "Home Meal Replacement item"));
  if (usedIn) blockers.push(`${plural(usedIn, "recipe")} (as a sub-recipe)`);

  if (blockers.length > 0) {
    const list = new Intl.ListFormat("en", { type: "conjunction" }).format(blockers);
    throw new Error(
      `Can't delete this recipe — it's still used by ${list}. Remove it from those first.`,
    );
  }

  await prisma.recipe.delete({ where: { id } });
  revalidatePath("/");
  revalidatePath("/recipes");
  redirect("/recipes");
}

// --- Ingredients ---------------------------------------------------------

const lineSchema = z.object({
  recipeId: z.string().min(1),
  itemId: z.string().min(1, "Pick an item"),
  quantity: z.coerce.number().min(0).default(0),
  unit: z.string().trim().min(1).default("each"),
  note: z.string().trim().optional(),
  groupName: z.string().trim().max(100).optional(),
  sortOrder: z.coerce.number().int().min(0).default(0),
});

export async function addRecipeItem(formData: FormData) {
  const user = await requireActiveUser("MANAGER");
  const d = lineSchema.parse({
    recipeId: formData.get("recipeId"),
    itemId: formData.get("itemId"),
    quantity: formData.get("quantity") || 0,
    unit: formData.get("unit") || "each",
    note: formData.get("note") || undefined,
    groupName: formData.get("groupName") || undefined,
    sortOrder: formData.get("sortOrder") || 0,
  });
  const existing = await prisma.recipeItem.findUnique({
    where: { recipeId_itemId: { recipeId: d.recipeId, itemId: d.itemId } },
  });
  const item = await prisma.item.findUnique({ where: { id: d.itemId } });
  if (!item) throw new Error("This ingredient no longer exists. Refresh the recipe.");
  if (recipePurchaseQuantity(1,d.unit,item)==null) throw new Error(`Use a unit convertible to ${item.unit}. Review the ingredient’s each weight, density or pack specification first.`);
  if (existing) throw new Error("This ingredient is already in the recipe. Use Edit ingredient to change its quantity or prep note.");
  await prisma.recipeItem.create({ data: { ...d, note: d.note || null, groupName: d.groupName || null, sortOrder: d.sortOrder } });
  const label = `${item?.name ?? "ingredient"} (${d.quantity} ${unitLabel(d.unit)})${d.note ? ` — ${d.note}` : ""}`;
  await logChange(
    d.recipeId,
    user,
    existing ? "Updated ingredient" : "Added ingredient",
    label,
  );
  revalidatePath("/");
  revalidatePath(`/recipes/${d.recipeId}`);
}

export async function removeRecipeItem(formData: FormData) {
  const user = await requireRole("MANAGER");
  const id = String(formData.get("id"));
  const recipeId = String(formData.get("recipeId"));
  const existing = await prisma.recipeItem.findUnique({ where: { id }, include: { item: true } });
  await prisma.recipeItem.delete({ where: { id } });
  await logChange(recipeId, user, "Removed ingredient", existing?.item.name);
  revalidatePath("/");
  revalidatePath(`/recipes/${recipeId}`);
}

export async function updateRecipeIngredient(_previous: { error: string; saved: boolean }, formData: FormData) {
  const user = await requireRole("MANAGER");
  try {
    const d = lineSchema.parse({ recipeId: formData.get("recipeId"), itemId: formData.get("itemId"), quantity: formData.get("quantity"), unit: formData.get("unit"), note: formData.get("note") || undefined, groupName: formData.get("groupName") || undefined, sortOrder: formData.get("sortOrder") || 0 });
    const id = z.string().min(1).parse(formData.get("id"));
    await prisma.$transaction(async tx => {
      const [existing, item] = await Promise.all([tx.recipeItem.findUnique({ where: { id }, include: { item: true } }), tx.item.findUnique({ where: { id: d.itemId } })]);
      if (!existing || existing.recipeId !== d.recipeId || !item) throw new Error("The recipe line or ingredient no longer exists. Refresh the recipe.");
      if ((existing.itemId !== d.itemId || existing.unit !== d.unit) && recipePurchaseQuantity(1,d.unit,item)==null) throw new Error(`Use a unit convertible to ${item.unit} for the selected ingredient. Review the ingredient’s each weight, density or pack specification first.`);
      const duplicate = await tx.recipeItem.findUnique({ where: { recipeId_itemId: { recipeId: d.recipeId, itemId: d.itemId } } });
      if (duplicate && duplicate.id !== id) throw new Error("This ingredient already has a line in the recipe. Edit that line, or consolidate through Ingredient cleanup.");
      await tx.recipeItem.update({ where: { id }, data: { itemId: d.itemId, quantity: d.quantity, unit: d.unit, note: d.note || null, groupName: d.groupName || null, sortOrder: d.sortOrder } });
      const recipe = await tx.recipe.update({ where: { id: d.recipeId }, data: { version: { increment: 1 } } });
      await tx.recipeChange.create({ data: { recipeId: recipe.id, version: recipe.version, summary: "Updated ingredient", detail: `${existing.item.name} (${existing.quantity} ${existing.unit}) → ${item.name} (${d.quantity} ${d.unit})${d.note ? ` — ${d.note}` : ""}`, userId: user.id, userName: user.name } });
    });
    revalidatePath("/", "layout");
    return { error: "", saved: true };
  } catch (error) { return { error: error instanceof Error ? error.message : "Could not save the ingredient line.", saved: false }; }
}

export async function addRecipeIngredientWithState(_previous: { error: string }, formData: FormData) {
  await requireActiveUser("MANAGER");
  try { await addRecipeItem(formData); return { error: "" }; }
  catch (error) { return { error: error instanceof Error ? error.message : "Could not add the ingredient." }; }
}

// --- Sub-recipes ---------------------------------------------------------

const componentSchema = z.object({
  parentId: z.string().min(1),
  childId: z.string().min(1, "Pick a recipe"),
  quantity: z.coerce.number().positive().default(1),
  unit: z.string().trim().min(1).default("serving"),
});

export async function addSubRecipe(formData: FormData) {
  const user = await requireRole("MANAGER");
  const d = componentSchema.parse({
    parentId: formData.get("parentId"),
    childId: formData.get("childId"),
    quantity: formData.get("quantity") || 1,
    unit: formData.get("unit") || "serving",
  });

  if (d.childId === d.parentId) {
    throw new Error("A recipe can't be a sub-recipe of itself.");
  }
  // Guard against cycles: the new child must not already use the parent.
  if (await usesRecipe(d.childId, d.parentId)) {
    throw new Error("That would create a circular sub-recipe reference.");
  }

  const child = await prisma.recipe.findUnique({ where: { id: d.childId } });
  await prisma.recipeComponent.upsert({
    where: { parentId_childId: { parentId: d.parentId, childId: d.childId } },
    create: d,
    update: { quantity: d.quantity, unit: d.unit },
  });
  await logChange(d.parentId, user, "Added sub-recipe", `${child?.name ?? "recipe"} (${d.quantity} ${d.unit})`);
  revalidatePath("/");
  revalidatePath(`/recipes/${d.parentId}`);
}

export async function removeSubRecipe(formData: FormData) {
  const user = await requireRole("MANAGER");
  const id = String(formData.get("id"));
  const parentId = String(formData.get("parentId"));
  const existing = await prisma.recipeComponent.findUnique({ where: { id }, include: { child: true } });
  await prisma.recipeComponent.delete({ where: { id } });
  await logChange(parentId, user, "Removed sub-recipe", existing?.child.name);
  revalidatePath("/");
  revalidatePath(`/recipes/${parentId}`);
}

// Does `recipeId` (transitively) already contain `targetId` as a component?
async function usesRecipe(recipeId: string, targetId: string): Promise<boolean> {
  const seen = new Set<string>();
  const stack = [recipeId];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === targetId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    const components = await prisma.recipeComponent.findMany({
      where: { parentId: current },
      select: { childId: true },
    });
    for (const c of components) stack.push(c.childId);
  }
  return false;
}
