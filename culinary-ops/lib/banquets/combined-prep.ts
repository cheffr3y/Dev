import type { RecipeTreeNode } from "../../components/RecipeBuild";
import { componentBatchFactor } from "../recipes/costing";

// Weekly combined prep: one row per recipe across every active event in the
// week, menu items and every level of sub-recipe, with the share each event
// (and each parent dish) is responsible for. Event packets stay separate; this
// sheet is for batching the shared work once.

export type CombinedPrepEvent = {
  id: string;
  label: string;
  lines: Array<{ id: string; recipeId: string; orderedQty: number; unit: string; description: string | null }>;
};

export type CombinedPrepUse = {
  eventId: string;
  eventLabel: string;
  /** Parent dish this was built for; null when it is on the event menu directly. */
  via: string | null;
  qty: number;
  unit: string;
  batches: number;
  converted: boolean;
  note: string | null;
};

export type CombinedPrepRow = {
  node: RecipeTreeNode;
  onMenu: boolean;
  /** Deepest level this recipe is used at (0 = menu item). Deeper builds go first. */
  depth: number;
  totalBatches: number;
  uses: CombinedPrepUse[];
  /** Uses whose units would not convert to this recipe's yield unit. */
  unconverted: number;
};

export function buildCombinedPrep(events: CombinedPrepEvent[], byId: Map<string, RecipeTreeNode>) {
  const rows = new Map<string, CombinedPrepRow>();
  const missing: string[] = [];

  function add(node: RecipeTreeNode, depth: number, use: CombinedPrepUse) {
    const row = rows.get(node.id) ?? { node, onMenu: false, depth, totalBatches: 0, uses: [], unconverted: 0 };
    row.onMenu ||= use.via == null;
    row.depth = Math.max(row.depth, depth);
    row.totalBatches += use.batches;
    if (!use.converted) row.unconverted++;
    // Same event, same parent, same unit: one line on the sheet.
    const same = row.uses.find(u => u.eventId === use.eventId && u.via === use.via && u.unit === use.unit && u.note === use.note);
    if (same) { same.qty += use.qty; same.batches += use.batches; same.converted &&= use.converted; }
    else row.uses.push({ ...use });
    rows.set(node.id, row);
  }

  function walk(node: RecipeTreeNode, batches: number, depth: number, event: CombinedPrepEvent, stack: Set<string>) {
    const next = new Set(stack).add(node.id);
    for (const component of node.components) {
      const child = byId.get(component.childId);
      if (!child || next.has(child.id)) continue;
      const factor = componentBatchFactor(component.quantity, component.unit, child.yieldQty, child.yieldUnit);
      const childBatches = batches * factor.batches;
      add(child, depth + 1, {
        eventId: event.id, eventLabel: event.label, via: node.name,
        qty: component.quantity * batches, unit: component.unit,
        batches: childBatches, converted: factor.converted, note: null,
      });
      walk(child, childBatches, depth + 1, event, next);
    }
  }

  for (const event of events) {
    for (const line of event.lines) {
      const node = byId.get(line.recipeId);
      if (!node) { missing.push(`${event.label}: a menu line points to a recipe that no longer exists.`); continue; }
      const factor = componentBatchFactor(line.orderedQty, line.unit, node.yieldQty, node.yieldUnit);
      add(node, 0, {
        eventId: event.id, eventLabel: event.label, via: null,
        qty: line.orderedQty, unit: line.unit, batches: factor.batches,
        converted: factor.converted, note: line.description?.trim() || null,
      });
      walk(node, factor.batches, 0, event, new Set());
    }
  }

  const all = [...rows.values()];
  const byName = (a: CombinedPrepRow, b: CombinedPrepRow) => a.node.name.localeCompare(b.node.name);
  return {
    menuItems: all.filter(r => r.onMenu).sort(byName),
    // Build order: deepest components first so they are ready for their parents.
    subRecipes: all.filter(r => !r.onMenu).sort((a, b) => b.depth - a.depth || byName(a, b)),
    missing,
  };
}

/** How many distinct events a row is shared across. */
export function eventCount(row: CombinedPrepRow): number {
  return new Set(row.uses.map(u => u.eventId)).size;
}
