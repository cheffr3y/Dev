// Roadmap 5.6: the chef's copy of a packet. Built from the same recipe tree the
// station cards print from, so the lists and the cards always agree.
//   • Make-ahead list: every recipe and sub-recipe, longest first. Recipes with
//     no prep or cook time are listed last and flagged so someone fills them in.
//   • Station index: every recipe and sub-recipe grouped by station.
import { componentBatchFactor } from "../recipes/costing";

export type ChefCopyNode = {
  id: string;
  name: string;
  station?: string | null;
  yieldQty: number;
  yieldUnit: string;
  prepMinutes?: number | null;
  cookMinutes?: number | null;
  shelfLife?: string | null;
  holdLifeDays?: number | null;
  components: Array<{ childId: string; quantity: number; unit: string }>;
};

export type ChefCopyRoot = { node: ChefCopyNode; totalBatches: number };

export type ChefCopyRecipe = {
  id: string;
  name: string;
  station: string | null;
  batches: number; // total full batches needed across the whole packet
  yieldQty: number;
  yieldUnit: string;
  minutes: number | null; // prep + cook, null when neither is recorded
  holdLife: string | null;
  subRecipe: boolean; // only reached as a sub-recipe of another dish
};

export const NO_STATION = "No station set";

// Every recipe the packet needs, with total batches summed across all the dishes
// that use it. Cycles contribute nothing past the first visit on a path.
export function collectPacketRecipes(roots: ChefCopyRoot[], byId: Map<string, ChefCopyNode>): ChefCopyRecipe[] {
  const totals = new Map<string, { batches: number; root: boolean }>();
  const walk = (node: ChefCopyNode, batches: number, root: boolean, stack: Set<string>) => {
    if (stack.has(node.id)) return;
    const entry = totals.get(node.id) ?? { batches: 0, root: false };
    entry.batches += batches;
    entry.root ||= root;
    totals.set(node.id, entry);
    const next = new Set(stack).add(node.id);
    for (const c of node.components) {
      const child = byId.get(c.childId);
      if (!child) continue;
      const { batches: per } = componentBatchFactor(c.quantity, c.unit, child.yieldQty, child.yieldUnit);
      walk(child, per * batches, false, next);
    }
  };
  for (const root of roots) walk(root.node, root.totalBatches, true, new Set());
  return [...totals].map(([id, { batches, root }]) => {
    const node = byId.get(id) ?? roots.find((r) => r.node.id === id)!.node;
    const hasTime = node.prepMinutes != null || node.cookMinutes != null;
    return {
      id, name: node.name, station: node.station?.trim() || null, batches,
      yieldQty: node.yieldQty, yieldUnit: node.yieldUnit,
      minutes: hasTime ? (node.prepMinutes ?? 0) + (node.cookMinutes ?? 0) : null,
      holdLife: node.shelfLife?.trim() || (node.holdLifeDays != null ? `${node.holdLifeDays} ${node.holdLifeDays === 1 ? "day" : "days"}` : null),
      subRecipe: !root,
    };
  });
}

// Longest first; ties by name. Missing times go last, alphabetically.
export function makeAheadList(recipes: ChefCopyRecipe[]): { timed: ChefCopyRecipe[]; missingTime: ChefCopyRecipe[] } {
  const byName = (a: ChefCopyRecipe, b: ChefCopyRecipe) => a.name.localeCompare(b.name);
  return {
    timed: recipes.filter((r) => r.minutes != null).sort((a, b) => b.minutes! - a.minutes! || byName(a, b)),
    missingTime: recipes.filter((r) => r.minutes == null).sort(byName),
  };
}

// Stations alphabetically, "No station set" last; recipes by name inside each.
export function stationIndex(recipes: ChefCopyRecipe[]): Array<{ station: string; recipes: ChefCopyRecipe[] }> {
  const groups = new Map<string, ChefCopyRecipe[]>();
  for (const r of recipes) {
    const key = r.station ?? NO_STATION;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups]
    .sort(([a], [b]) => (a === NO_STATION ? 1 : b === NO_STATION ? -1 : a.localeCompare(b)))
    .map(([station, list]) => ({ station, recipes: list.sort((a, b) => a.name.localeCompare(b.name)) }));
}

// "2 h 30 min", "45 min".
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h > 0 ? (m > 0 ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}
