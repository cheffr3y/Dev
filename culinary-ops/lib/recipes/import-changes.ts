import { unitLabel, convertQty } from "./units";
import { num } from "./costing";
import { targetKey, type PlannedLine } from "./import-plan";
import type { ParsedRecipe } from "./import-parse";

// What a paste changes in a recipe that is already here. The review screen and the save both use
// this, so the chef sees exactly what will be added, changed and taken out.

export type CurrentLine = { ref: string; name: string; quantity: number; unit: string; note: string; group: string };
export type CurrentRecipe = {
  id: string; name: string; category: string; station: string; yieldQty: number; yieldUnit: string; menuPrice: number | null; holdLifeDays: number | null;
  prepMinutes: number | null; cookMinutes: number | null; shelfLife: string; storage: string; criticalNotes: string; allergens: string[]; steps: string[];
  lines: CurrentLine[];
  /** Left over from other recipes and used here. A paste never touches these. */
  byproducts: { name: string; recipeId: string }[];
  /** Recipes this one goes into, and the unit they measure it in. */
  usedIn: { name: string; unit: string }[];
  /** This recipe and everything that contains it: none of them can be an ingredient here. */
  loops: string[];
  /** Changes whenever the recipe does, so a review of an older copy can't be saved over newer work. */
  basis: string;
};

const amount = (line: Pick<CurrentLine, "quantity" | "unit">) => `${num(line.quantity)} ${unitLabel(line.unit)}`;
export const lineText = (line: Pick<CurrentLine, "quantity" | "unit" | "note">) => `${amount(line)}${line.note ? `, ${line.note}` : ""}`;

export type LineChanges = {
  added: PlannedLine[];
  changed: { line: PlannedLine; was: CurrentLine }[];
  same: PlannedLine[];
  /** In the recipe, but not in the paste. */
  missing: CurrentLine[];
};
export function compareLines(current: CurrentLine[], planned: PlannedLine[]): LineChanges {
  const before = new Map(current.map(line => [line.ref, line])), changes: LineChanges = { added: [], changed: [], same: [], missing: [] };
  for (const line of planned) {
    const was = before.get(targetKey(line.target));
    if (!was) changes.added.push(line);
    // Sub-recipe lines have no group to save.
    else if (was.quantity !== line.quantity || was.unit !== line.unit || was.note !== line.note || (line.target.kind === "item" && was.group !== line.group)) changes.changed.push({ line, was });
    else changes.same.push(line);
  }
  const kept = new Set(planned.map(line => targetKey(line.target)));
  changes.missing = current.filter(line => !kept.has(line.ref));
  return changes;
}

/**
 * The yield to save. The recipe's own unit stays whenever the paste converts to it (4 gal is 512 fl oz),
 * because the menu price is per yield unit and other recipes measure this one by it.
 */
export function updatedYield(parsed: Pick<ParsedRecipe, "yieldQty" | "yieldUnit">, current: Pick<CurrentRecipe, "yieldQty" | "yieldUnit">): { yieldQty: number; yieldUnit: string } {
  if (parsed.yieldQty == null || !(parsed.yieldQty > 0)) return { yieldQty: current.yieldQty, yieldUnit: current.yieldUnit };
  const converted = convertQty(parsed.yieldQty, parsed.yieldUnit, current.yieldUnit);
  if (converted == null) return { yieldQty: parsed.yieldQty, yieldUnit: parsed.yieldUnit };
  return { yieldQty: Number(converted.toFixed(4)), yieldUnit: current.yieldUnit };
}

/** A new yield unit must still convert to the units other recipes measure this one in. */
export function yieldUnitProblem(yieldUnit: string, current: Pick<CurrentRecipe, "yieldUnit" | "usedIn">): string | null {
  const stuck = current.usedIn.filter(use => convertQty(1, use.unit, current.yieldUnit) != null && convertQty(1, use.unit, yieldUnit) == null);
  if (!stuck.length) return null;
  return `${stuck[0].name}${stuck.length > 1 ? ` and ${stuck.length - 1} more` : ""} measures this recipe in ${unitLabel(stuck[0].unit)}, which doesn't convert to ${unitLabel(yieldUnit) || "that"}. Use a yield unit like ${unitLabel(current.yieldUnit)}.`;
}
