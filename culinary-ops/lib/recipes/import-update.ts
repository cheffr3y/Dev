import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { measurementSelect } from "../ingredients/measurements";
import { parseAllergens, serializeAllergens } from "./allergens";
import { recipeReaches } from "./byproducts";
import { compareLines, lineText, yieldUnitProblem, type CurrentRecipe } from "./import-changes";
import { planImport, recipeUpdateSchema } from "./import-plan";
import { createNewItems, inImportTransaction, instructionsFrom, pasteNotes, refuse, rememberMatches, type ImportResult } from "./import-save";
import { categoryToSave } from "./recipe-categories";
import { diffRecipe } from "./recipe-diff";

/** The recipe a paste is about to change, read the same way for the review and for the save. */
export async function loadCurrentRecipe(db: PrismaClient | Prisma.TransactionClient, id: string): Promise<CurrentRecipe | null> {
  const [recipe, graph] = await Promise.all([
    db.recipe.findUnique({ where: { id }, include: {
      items: { include: { item: { select: { name: true } } }, orderBy: [{ sortOrder: "asc" }, { item: { name: "asc" } }] },
      components: { include: { child: { select: { name: true } } }, orderBy: { child: { name: "asc" } } },
      usedIn: { include: { parent: { select: { name: true } } }, orderBy: { parent: { name: "asc" } } },
      byproductUses: { include: { byproduct: { select: { name: true, recipeId: true } } }, orderBy: { byproduct: { name: "asc" } } },
    } }),
    db.recipe.findMany({ select: { id: true, components: { select: { childId: true } }, byproductUses: { select: { byproduct: { select: { recipeId: true } } } } } }),
  ]);
  if (!recipe) return null;
  const own = {
    id, name: recipe.name, category: recipe.category, station: recipe.station ?? "", yieldQty: recipe.yieldQty, yieldUnit: recipe.yieldUnit, menuPrice: recipe.menuPrice, holdLifeDays: recipe.holdLifeDays,
    prepMinutes: recipe.prepMinutes, cookMinutes: recipe.cookMinutes, shelfLife: recipe.shelfLife ?? "", storage: recipe.storage ?? "", criticalNotes: recipe.criticalNotes ?? "", allergens: parseAllergens(recipe.allergens),
    steps: (recipe.instructions ?? "").split(/\r?\n/).map(step => step.trim()).filter(Boolean),
    lines: [
      ...recipe.items.map(line => ({ ref: `item:${line.itemId}`, name: line.item.name, quantity: line.quantity, unit: line.unit, note: line.note ?? "", group: line.groupName ?? "" })),
      ...recipe.components.map(line => ({ ref: `recipe:${line.childId}`, name: line.child.name, quantity: line.quantity, unit: line.unit, note: line.note ?? "", group: "" })),
    ],
    byproducts: recipe.byproductUses.map(use => ({ name: use.byproduct.name, recipeId: use.byproduct.recipeId })),
  };
  return { ...own, usedIn: recipe.usedIn.map(use => ({ name: use.parent.name, unit: use.unit })),
    loops: graph.filter(node => recipeReaches(node.id, id, graph)).map(node => node.id), basis: createHash("sha256").update(JSON.stringify(own)).digest("hex") };
}

/**
 * Changes an existing recipe to match a reviewed paste, all or nothing. The recipe keeps its id, lot code,
 * menu price, label days, labor, diet, by-products and history; only what the review shows is written.
 */
export async function saveRecipeUpdate(db: PrismaClient, user: { id: string; name: string | null }, payload: unknown): Promise<ImportResult> {
  const parsed = recipeUpdateSchema.safeParse(payload);
  if (!parsed.success) return refuse(parsed.error.issues.map(issue => issue.message));
  const input = parsed.data, recipeId = input.recipeId;
  return inImportTransaction(db, async tx => {
    const [items, recipes, current, row] = await Promise.all([
      tx.item.findMany({ select: { id: true, name: true, unit: true, ...measurementSelect } }),
      tx.recipe.findMany({ select: { id: true, name: true, yieldQty: true, yieldUnit: true } }),
      loadCurrentRecipe(tx, recipeId), tx.recipe.findUnique({ where: { id: recipeId } }),
    ]);
    if (!current || !row) return refuse(["This recipe was deleted. Use Paste a recipe to add it again."]);
    if (current.basis !== input.basis) return refuse(["This recipe was changed after you opened this review, so nothing was saved. Start over and paste again to compare with the recipe as it is now."]);
    const plan = planImport(input, { items, recipes }, { id: recipeId, loops: new Set(current.loops) }), yieldProblem = yieldUnitProblem(input.yieldUnit, current);
    if (plan.problems.length || yieldProblem) return refuse([...plan.problems.map(problem => problem.message), ...(yieldProblem ? [yieldProblem] : [])]);

    const created = await createNewItems(tx, plan), changes = compareLines(current.lines, plan.lines);
    const keep = new Set(input.keep), kept = changes.missing.filter(line => keep.has(line.ref)), removed = changes.missing.filter(line => !keep.has(line.ref));
    const idsOf = (kind: "item" | "recipe") => removed.flatMap(line => line.ref.startsWith(`${kind}:`) ? [line.ref.slice(kind.length + 1)] : []);
    await tx.recipeItem.deleteMany({ where: { recipeId, itemId: { in: idsOf("item") } } });
    await tx.recipeComponent.deleteMany({ where: { parentId: recipeId, childId: { in: idsOf("recipe") } } });
    for (const line of plan.lines) {
      const amounts = { quantity: line.quantity, unit: line.unit, note: line.note || null };
      if (line.target.kind === "recipe") {
        const ids = { parentId: recipeId, childId: line.target.id };
        await tx.recipeComponent.upsert({ where: { parentId_childId: ids }, create: { ...ids, ...amounts }, update: amounts });
      } else {
        const ids = { recipeId, itemId: line.target.kind === "item" ? line.target.id : created.get(line.key)! }, data = { ...amounts, groupName: line.group || null, sortOrder: line.sortOrder };
        await tx.recipeItem.upsert({ where: { recipeId_itemId: ids }, create: { ...ids, ...data }, update: data });
      }
    }
    // Kept lines go after the pasted ones, in the order they were in.
    for (const [index, line] of kept.entries()) if (line.ref.startsWith("item:"))
      await tx.recipeItem.update({ where: { recipeId_itemId: { recipeId, itemId: line.ref.slice(5) } }, data: { sortOrder: plan.lines.length + index } });

    const data = {
      name: input.name, category: categoryToSave(input.category, current.category), station: input.station || null, yieldQty: input.yieldQty, yieldUnit: input.yieldUnit,
      prepMinutes: input.prepMinutes, cookMinutes: input.cookMinutes, shelfLife: input.shelfLife || null, storage: input.storage || null, criticalNotes: input.criticalNotes || null,
      allergens: serializeAllergens(input.allergens) || null, instructions: instructionsFrom(input.steps),
    };
    // Same steps, same text: old line endings aren't a change.
    if (data.instructions === (current.steps.join("\n") || null)) data.instructions = row.instructions;
    const detail = [
      ...diffRecipe(row, data),
      ...changes.added.map(line => `Added ${line.name}: ${lineText(line)}`),
      ...changes.changed.map(({ line, was }) => `${line.name}: ${lineText(was)} → ${lineText(line)}`),
      ...removed.map(line => `Removed ${line.name}: ${lineText(line)}`),
    ];
    if (detail.length) {
      detail.push(...pasteNotes(plan, input.skipped));
      // The whole method is swapped at once, so the old one stays readable in the history.
      if (data.instructions !== row.instructions && current.steps.length) detail.push("Method before this update:", ...current.steps);
      const { version } = await tx.recipe.update({ where: { id: recipeId }, data: { ...data, version: { increment: 1 } } });
      await tx.recipeChange.create({ data: { recipeId, version, summary: "Updated from pasted text", detail: detail.join("\n"), userId: user.id, userName: user.name } });
    }
    await rememberMatches(tx, input, plan, created, [...items, ...recipes]);
    return { ok: true, recipeId };
  });
}
