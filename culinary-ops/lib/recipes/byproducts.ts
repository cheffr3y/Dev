import { convertQty } from "./units";

// By-products: what a recipe leaves behind that other recipes use, like whey from ricotta.
// They cost nothing (the recipe that makes them keeps the full batch cost) and never add a batch or a
// purchase. They do carry the making recipe's allergens, diet and unchecked labels into every recipe
// that uses them. `byproductUses` is a required key on every node those roll-ups read, so the compiler
// points out any recipe loader that forgets byproductUseSelect.

export type ByproductUse = {
  id?: string;
  quantity: number;
  unit: string;
  note?: string | null;
  byproduct: { id?: string; name: string; recipeId: string };
};

export const byproductUseSelect = {
  select: { id: true, quantity: true, unit: true, note: true, byproduct: { select: { id: true, name: true, recipeId: true } } },
  orderBy: { byproduct: { name: "asc" } },
} as const;

/** What a recipe leaves behind, for the "Save for other recipes" note on cards and the production check. */
export const byproductSelect = {
  where: { active: true },
  select: { id: true, name: true, quantity: true, unit: true, storage: true, holdLifeDays: true },
  orderBy: { name: "asc" },
} as const;

/** Every recipe whose allergens, diet and label checks reach this one: sub-recipes, then by-product makers. */
export function tagSources(node: { components: { childId: string }[]; byproductUses?: ByproductUse[] }): string[] {
  return [...node.components.map((line) => line.childId), ...(node.byproductUses ?? []).map((line) => line.byproduct.recipeId)];
}

export type ByproductGraphNode = { id: string; components: { childId: string }[]; byproductUses?: { byproduct: { recipeId: string } }[] };

/** Does `from` already contain `target`, through sub-recipes or by-products? Used to refuse loops. */
export function recipeReaches(from: string, target: string, recipes: ByproductGraphNode[]): boolean {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const seen = new Set<string>(), queue = [from];
  while (queue.length) {
    const id = queue.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (!node) continue;
    queue.push(...node.components.map((line) => line.childId), ...(node.byproductUses ?? []).map((line) => line.byproduct.recipeId));
  }
  return false;
}

export type ByproductPlanRecipe = {
  id: string; name: string; yieldQty: number; yieldUnit: string;
  components: { childId: string; quantity: number; unit: string }[];
  byproductUses?: ByproductUse[];
  byproducts?: { id: string; name: string; quantity: number; unit: string }[];
};
export type ByproductBalance = {
  id: string; name: string; makerId: string; makerName: string; unit: string;
  /** null when an amount can't be converted into the by-product's own unit. */
  available: number | null; needed: number | null;
  /** Positive when there isn't enough. */
  short: number | null;
  usedBy: string[];
};

/**
 * What the planned work leaves behind against what it uses. It only reports: a shortage never adds a
 * batch of the making recipe to the plan.
 */
export function byproductBalances(lines: { recipeId: string | null; quantity: number | null; unit: string }[], recipes: ByproductPlanRecipe[]): ByproductBalance[] {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const made = new Map<string, number | null>(), needed = new Map<string, number | null>(), usedBy = new Map<string, Set<string>>();
  const about = new Map(recipes.flatMap((recipe) => (recipe.byproducts ?? []).map((row) => [row.id, { ...row, maker: recipe }] as const)));
  const add = (totals: Map<string, number | null>, key: string, value: number | null) => {
    const before = totals.has(key) ? totals.get(key)! : 0;
    totals.set(key, value == null || before == null ? null : before + value);
  };
  const visit = (id: string, batches: number | null, path: Set<string>) => {
    const recipe = byId.get(id);
    if (!recipe || path.has(id)) return;
    for (const row of recipe.byproducts ?? []) add(made, row.id, batches == null ? null : row.quantity * batches);
    for (const use of recipe.byproductUses ?? []) {
      const key = use.byproduct.id!, unit = about.get(key)?.unit;
      const each = unit ? convertQty(use.quantity, use.unit, unit) : null;
      add(needed, key, batches == null || each == null ? null : each * batches);
      usedBy.set(key, (usedBy.get(key) ?? new Set()).add(recipe.name));
    }
    const next = new Set(path).add(id);
    for (const line of recipe.components) visit(line.childId, batchesOf(byId.get(line.childId), line.quantity, line.unit, batches), next);
  };
  for (const line of lines) if (line.recipeId && line.quantity !== 0) visit(line.recipeId, line.quantity == null ? null : batchesOf(byId.get(line.recipeId), line.quantity, line.unit, 1), new Set());
  return [...needed.keys()].flatMap((key) => {
    const row = about.get(key);
    if (!row) return [];
    const need = needed.get(key)!, have = made.has(key) ? made.get(key)! : 0;
    return [{ id: key, name: row.name, makerId: row.maker.id, makerName: row.maker.name, unit: row.unit, available: have, needed: need,
      short: need == null || have == null ? null : Math.max(0, need - have), usedBy: [...usedBy.get(key)!].sort((a, b) => a.localeCompare(b)) }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function batchesOf(recipe: ByproductPlanRecipe | undefined, quantity: number, unit: string, times: number | null): number | null {
  if (!recipe || times == null || !(recipe.yieldQty > 0)) return null;
  const converted = convertQty(quantity, unit, recipe.yieldUnit);
  return converted == null || !Number.isFinite(converted) ? null : (converted / recipe.yieldQty) * times;
}
