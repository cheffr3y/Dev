import { Prisma, type PrismaClient } from "@prisma/client";
import { measurementSelect } from "../ingredients/measurements";
import { generateProdCode } from "../prep/prep";
import { serializeAllergens } from "./allergens";
import { importKey } from "./import-match";
import { planImport, recipeImportSchema, type ImportPlan, type RecipeImport } from "./import-plan";

export type ImportResult = { ok: true; recipeId: string } | { ok: false; error: string };

const MESSAGES = 4;

type Named = { id: string; name: string };
const firstMessages = (messages: string[]) => [...new Set(messages)].slice(0, MESSAGES).join(" ");
export const refuse = (messages: string[]) => ({ ok: false as const, error: firstMessages(messages) });
export const instructionsFrom = (steps: string[]) => steps.map(step => step.replace(/\s*\n\s*/g, " ")).join("\n") || null;

/** One serializable transaction, tried again when someone else saves at the same moment. */
export async function inImportTransaction(db: PrismaClient, run: (tx: Prisma.TransactionClient) => Promise<ImportResult>): Promise<ImportResult> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(run, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code) && attempt < 2) continue;
      throw error;
    }
  }
  return { ok: false, error: "The catalog is busy. Try saving again." };
}

/** Adds the paste's new ingredients. Returns the new id for each planned line's key. */
export async function createNewItems(tx: Prisma.TransactionClient, plan: ImportPlan): Promise<Map<string, string>> {
  const created = new Map<string, string>();
  for (const line of plan.lines) if (line.target.kind === "new") {
    // No price, allergen or diet is claimed for a new ingredient; Cleanup lists it until someone checks the label.
    const { name, category, unit } = line.target, item = await tx.item.create({ data: { name, category, unit } });
    created.set(line.key, item.id);
  }
  return created;
}

export const pasteNotes = (plan: ImportPlan, skipped: string[]) => {
  const added = plan.lines.filter(line => line.target.kind === "new").map(line => line.name);
  return [added.length ? `New ingredients: ${added.join(", ")}` : "", skipped.length ? `Left out: ${skipped.join("; ")}` : ""].filter(Boolean);
};

/** Keeps the wording the chef confirmed, so the next paste matches by itself. */
export async function rememberMatches(tx: Prisma.TransactionClient, input: Pick<RecipeImport, "lines">, plan: ImportPlan, created: Map<string, string>, catalog: Named[]) {
  const names = new Map(catalog.map(row => [row.id, row.name]));
  const wording = new Map(input.lines.flatMap((line, index) => {
    const key = importKey(line.source), planned = plan.lines.find(row => row.from.includes(index))!;
    return key ? [[key, { label: line.source, itemId: line.target.kind === "item" ? line.target.id : created.get(planned.key) ?? null, recipeId: line.target.kind === "recipe" ? line.target.id : null }] as const] : [];
  }));
  const known = new Set((await tx.recipeImportMatch.findMany({ where: { key: { in: [...wording.keys()] } }, select: { key: true } })).map(row => row.key));
  for (const [key, match] of wording) {
    // The catalog's own words match by themselves; remember only what had to be confirmed.
    const own = names.get(match.itemId ?? match.recipeId ?? "") ?? plan.lines.find(line => created.get(line.key) === match.itemId)?.name ?? "";
    if (known.has(key) || importKey(own) !== key) await tx.recipeImportMatch.upsert({ where: { key }, create: { key, ...match }, update: match });
  }
}

// Saves a reviewed paste in one transaction: new ingredients, the recipe with all its lines, its
// first changelog entry and the matches to remember. All of it saves, or none of it does.
export async function saveRecipeImport(db: PrismaClient, user: { id: string; name: string | null }, payload: unknown): Promise<ImportResult> {
  const parsed = recipeImportSchema.safeParse(payload);
  if (!parsed.success) return refuse(parsed.error.issues.map(issue => issue.message));
  const input = parsed.data;
  return inImportTransaction(db, async tx => {
    const [items, recipes] = await Promise.all([
      tx.item.findMany({ select: { id: true, name: true, unit: true, ...measurementSelect } }),
      tx.recipe.findMany({ select: { id: true, name: true, yieldQty: true, yieldUnit: true, prodCode: true } }),
    ]);
    // The catalog may have changed since the review opened, so every check runs again here.
    const plan = planImport(input, { items, recipes });
    if (plan.problems.length) return refuse(plan.problems.map(problem => problem.message));

    const created = await createNewItems(tx, plan);
    const prodCode = generateProdCode(input.name, new Set(recipes.map(recipe => recipe.prodCode)));
    const recipe = await tx.recipe.create({ data: {
      name: input.name, category: input.category, station: input.station || null, yieldQty: input.yieldQty, yieldUnit: input.yieldUnit, prodCode,
      prepMinutes: input.prepMinutes, cookMinutes: input.cookMinutes, shelfLife: input.shelfLife || null, storage: input.storage || null, criticalNotes: input.criticalNotes || null,
      allergens: serializeAllergens(input.allergens) || null, instructions: instructionsFrom(input.steps),
      items: { create: plan.lines.filter(line => line.target.kind !== "recipe").map(line => ({ itemId: line.target.kind === "item" ? line.target.id : created.get(line.key)!,
        quantity: line.quantity, unit: line.unit, note: line.note || null, groupName: line.group || null, sortOrder: line.sortOrder })) },
      components: { create: plan.lines.flatMap(line => line.target.kind === "recipe" ? [{ childId: line.target.id, quantity: line.quantity, unit: line.unit, note: line.note || null }] : []) },
    } });
    await tx.recipeChange.create({ data: { recipeId: recipe.id, summary: "Imported from pasted text", userId: user.id, userName: user.name, detail: [`Production code: ${prodCode}`, ...pasteNotes(plan, input.skipped)].join("\n") } });
    await rememberMatches(tx, input, plan, created, [...items, ...recipes]);
    return { ok: true, recipeId: recipe.id };
  });
}
