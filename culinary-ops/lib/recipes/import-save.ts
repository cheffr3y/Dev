import { Prisma, type PrismaClient } from "@prisma/client";
import { measurementSelect } from "../ingredients/measurements";
import { generateProdCode } from "../prep/prep";
import { serializeAllergens } from "./allergens";
import { importKey } from "./import-match";
import { planImport, recipeImportSchema } from "./import-plan";

export type ImportResult = { ok: true; recipeId: string } | { ok: false; error: string };

const MESSAGES = 4;

// Saves a reviewed paste in one transaction: new ingredients, the recipe with all its lines, its
// first changelog entry and the matches to remember. All of it saves, or none of it does.
export async function saveRecipeImport(db: PrismaClient, user: { id: string; name: string | null }, payload: unknown): Promise<ImportResult> {
  const parsed = recipeImportSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.slice(0, MESSAGES).map(issue => issue.message).join(" ") };
  const input = parsed.data;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const [items, recipes] = await Promise.all([
          tx.item.findMany({ select: { id: true, name: true, unit: true, ...measurementSelect } }),
          tx.recipe.findMany({ select: { id: true, name: true, yieldQty: true, yieldUnit: true, prodCode: true } }),
        ]);
        // The catalog may have changed since the review opened, so every check runs again here.
        const plan = planImport(input, { items, recipes });
        if (plan.problems.length) return { ok: false as const, error: [...new Set(plan.problems.map(problem => problem.message))].slice(0, MESSAGES).join(" ") };

        const created = new Map<string, string>();
        for (const line of plan.lines) if (line.target.kind === "new") {
          // No price, allergen or diet is claimed for a new ingredient; Cleanup lists it until someone checks the label.
          const { name, category, unit } = line.target, item = await tx.item.create({ data: { name, category, unit } });
          created.set(line.key, item.id);
        }
        const prodCode = generateProdCode(input.name, new Set(recipes.map(recipe => recipe.prodCode)));
        const recipe = await tx.recipe.create({ data: {
          name: input.name, category: input.category, station: input.station || null, yieldQty: input.yieldQty, yieldUnit: input.yieldUnit, prodCode,
          prepMinutes: input.prepMinutes, cookMinutes: input.cookMinutes, shelfLife: input.shelfLife || null, storage: input.storage || null, criticalNotes: input.criticalNotes || null,
          allergens: serializeAllergens(input.allergens) || null, instructions: input.steps.map(step => step.replace(/\s*\n\s*/g, " ")).join("\n") || null,
          items: { create: plan.lines.filter(line => line.target.kind !== "recipe").map(line => ({ itemId: line.target.kind === "item" ? line.target.id : created.get(line.key)!,
            quantity: line.quantity, unit: line.unit, note: line.note || null, groupName: line.group || null, sortOrder: line.sortOrder })) },
          components: { create: plan.lines.flatMap(line => line.target.kind === "recipe" ? [{ childId: line.target.id, quantity: line.quantity, unit: line.unit, note: line.note || null }] : []) },
        } });
        await tx.recipeChange.create({ data: { recipeId: recipe.id, summary: "Imported from pasted text", userId: user.id, userName: user.name,
          detail: [`Production code: ${prodCode}`, created.size ? `New ingredients: ${plan.lines.filter(line => line.target.kind === "new").map(line => line.name).join(", ")}` : "", input.skipped.length ? `Left out: ${input.skipped.join("; ")}` : ""].filter(Boolean).join("\n") } });

        const names = new Map([...items, ...recipes].map(row => [row.id, row.name]));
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
        return { ok: true as const, recipeId: recipe.id };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code) && attempt < 2) continue;
      throw error;
    }
  }
  return { ok: false, error: "The catalog is busy. Try saving again." };
}
