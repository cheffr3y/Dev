// Costing helpers. Recipe quantities are converted from the recipe's unit
// into the item's purchase/cost unit (e.g. 2 tbsp of an item bought by the
// gallon), so line cost = converted quantity * item.unitCost. When the two
// units aren't convertible (e.g. cups of an item costed by the lb) we fall
// back to the legacy same-unit assumption and report `converted: false` so
// the UI can flag the line.

import { recipePurchaseQuantity, type IngredientMeasure } from "../ingredients/measurements";
import { convertQty, unitFamily, unitLabel } from "./units";
import type { ByproductUse } from "./byproducts";

export type RecipeItemWithCost = {
  quantity: number;
  unit: string;
  item: IngredientMeasure & { unitCost: number; unit: string };
};

export function lineCost(ri: RecipeItemWithCost): { cost: number; converted: boolean } {
  const qty = recipePurchaseQuantity(ri.quantity, ri.unit, ri.item);
  if (qty == null) return { cost: ri.item.measurementReviewedAt ? Number.NaN : ri.quantity * (ri.item.unitCost ?? 0), converted: false };
  return { cost: qty * (ri.item.unitCost ?? 0), converted: true };
}

export function recipeCost(items: RecipeItemWithCost[]): number {
  return items.reduce((sum, ri) => sum + lineCost(ri).cost, 0);
}

// A recipe reduced to just what's needed to cost it, including sub-recipes.
export type RecipeCostNode = {
  id: string;
  yieldQty: number;
  yieldUnit: string;
  items: RecipeItemWithCost[];
  components: { childId: string; quantity: number; unit: string }[];
};

// How many child batches a sub-recipe line represents. The component quantity
// is given in `unit` (e.g. "2.5 gal"); we convert it into the child's yield
// unit and divide by the child's yield qty. When the unit can't convert to the
// yield unit (e.g. "gal" of something yielded in "servings") we fall back to
// treating the quantity as already being in yield units and report
// converted:false so callers can flag it.
export function componentBatchFactor(
  quantity: number,
  unit: string,
  childYieldQty: number,
  childYieldUnit: string,
): { batches: number; converted: boolean } {
  const denom = childYieldQty > 0 ? childYieldQty : 1;
  const inYield = convertQty(quantity, unit, childYieldUnit);
  if (inYield == null) return { batches: quantity / denom, converted: false };
  return { batches: inYield / denom, converted: true };
}

// Cost of a single sub-recipe line: child total cost × batches used.
export function componentLineCost(
  component: { childId: string; quantity: number; unit: string },
  costMap: Map<string, number>,
  byId: Map<string, RecipeCostNode>,
): number {
  const child = byId.get(component.childId);
  if (!child) return 0;
  const childTotal = costMap.get(component.childId) ?? 0;
  const { batches } = componentBatchFactor(component.quantity, component.unit, child.yieldQty, child.yieldUnit);
  return childTotal * batches;
}

// Build a map of recipeId -> fully-loaded cost (ingredients + nested
// sub-recipes). Cycles are guarded against and contribute nothing.
export function buildCostMap(recipes: RecipeCostNode[]): Map<string, number> {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const cache = new Map<string, number>();

  function cost(id: string, stack: Set<string>): number {
    const cached = cache.get(id);
    if (cached != null) return cached;
    const node = byId.get(id);
    if (!node || stack.has(id)) return 0;
    stack.add(id);
    let total = recipeCost(node.items);
    for (const c of node.components) {
      const child = byId.get(c.childId);
      if (!child) continue;
      const childTotal = cost(c.childId, stack);
      const { batches } = componentBatchFactor(c.quantity, c.unit, child.yieldQty, child.yieldUnit);
      total += childTotal * batches;
    }
    stack.delete(id);
    cache.set(id, total);
    return total;
  }

  for (const r of recipes) cost(r.id, new Set());
  return cache;
}

export type CostStatus = { total: number; complete: boolean; blockers: string[] };

/**
 * One cost-completeness rule for every surface (roadmap 3.1). A total is
 * "complete" only when every input supports it: a valid yield, at least one
 * line, every ingredient priced and convertible to its cost unit, and every
 * sub-recipe present, convertible, acyclic and itself complete. Incomplete
 * totals are still returned as estimates, but callers must not present them
 * as a cost or margin.
 */
export function buildCostStatus(recipes: RecipeCostNode[]): Map<string, CostStatus> {
  const byId = new Map(recipes.map(recipe => [recipe.id, recipe]));
  const totals = buildCostMap(recipes);
  const cache = new Map<string, CostStatus>();
  function status(id: string, stack: Set<string>): CostStatus {
    const cached = cache.get(id);
    if (cached) return cached;
    const node = byId.get(id);
    if (!node) return { total: 0, complete: false, blockers: ["Missing sub-recipe"] };
    if (stack.has(id)) return { total: 0, complete: false, blockers: ["Recipe cycle"] };
    const blockers = new Set<string>();
    if (!(node.yieldQty > 0) || !Number.isFinite(node.yieldQty) || !node.yieldUnit.trim()) blockers.add("Invalid yield");
    if (!node.items.length && !node.components.length) blockers.add("No ingredients yet");
    for (const line of node.items) {
      if (!Number.isFinite(line.quantity) || line.quantity < 0) blockers.add("Invalid ingredient quantity");
      if (isUnpriced(line.item.unitCost) || !Number.isFinite(line.item.unitCost)) blockers.add("Missing ingredient price");
      if (!lineCost(line).converted) blockers.add("Unit can't convert to the ingredient's cost unit");
    }
    const next = new Set(stack).add(id);
    for (const component of node.components) {
      const child = byId.get(component.childId);
      if (!child) { blockers.add("Missing sub-recipe"); continue; }
      if (!Number.isFinite(component.quantity) || component.quantity < 0) blockers.add("Invalid sub-recipe quantity");
      if (!componentBatchFactor(component.quantity, component.unit, child.yieldQty, child.yieldUnit).converted) blockers.add("Sub-recipe unit can't convert to its yield");
      const childStatus = status(child.id, next);
      if (!childStatus.complete) blockers.add(childStatus.blockers.includes("Recipe cycle") ? "Recipe cycle" : "Incomplete sub-recipe");
    }
    const result = { total: totals.get(id) ?? 0, complete: blockers.size === 0, blockers: [...blockers] };
    if (!stack.size) cache.set(id, result); else if (result.complete) cache.set(id, result);
    return result;
  }
  for (const recipe of recipes) cache.set(recipe.id, status(recipe.id, new Set()));
  return cache;
}

// A yield may be weight, volume, count, or servings. The denominator always
// stays in the saved yield unit; 5 lb at $4.69 is $0.938/lb, not per serving.
export function costPerYieldUnit(totalCost: number, yieldQty: number): number {
  if (!yieldQty || yieldQty <= 0) return 0;
  return totalCost / yieldQty;
}

export function costUnitLabel(yieldUnit: string): string {
  const unit = yieldUnit.trim();
  const serving = unit.match(/^(serving|portion)s?$/i);
  return serving ? serving[1].toLowerCase() : unitLabel(unit) || "unit";
}

const SMALL_UNITS = { weight: "oz", volume: "fl oz", count: "each" } as const;

// The rate a chef reads: per oz for weight, per fl oz for volume, each for counts.
// Servings, batches and other free-text yields keep their own unit. Display only:
// menu price and food cost stay on the yield unit.
export function kitchenUnitCost(perYieldUnit: number, yieldUnit: string): { cost: number; unit: string } {
  const family = unitFamily(yieldUnit), small = family && SMALL_UNITS[family];
  const size = small ? convertQty(1, yieldUnit, small) : null;
  return small && size ? { cost: perYieldUnit / size, unit: small } : { cost: perYieldUnit, unit: costUnitLabel(yieldUnit) };
}

// --- Price integrity -------------------------------------------------------
//
// A theoretical food cost is only as honest as its prices. Two gaps make it
// silently understated: an ingredient with no price on file (unitCost 0), and
// a price so old it no longer reflects what the vendor charges. These helpers
// surface both so the number can be trusted.

// An ingredient counts as unpriced when it has no cost on file.
export function isUnpriced(unitCost: number | null | undefined): boolean {
  return !(unitCost != null && unitCost > 0);
}

// Prices not re-costed within this many days are treated as stale and flagged
// for re-quoting. One knob for the whole app's "recently costed" assurance.
export const PRICE_STALE_DAYS = 90;

export type PriceFreshness = { label: string; stale: boolean; unpriced: boolean; untracked: boolean };

// Turn a priceUpdatedAt (and its cost) into a human freshness read: "no price"
// (understates cost), "not tracked" (priced but never stamped — informational,
// NOT an alarm, so a fresh install doesn't flag the whole catalog), stale
// (a real date older than the window), or fresh. `now` is injectable for tests.
// Only `unpriced` and `stale` are actionable "needs attention" states.
export function priceFreshness(
  priceUpdatedAt: Date | null | undefined,
  unitCost: number | null | undefined,
  now: Date = new Date(),
): PriceFreshness {
  if (isUnpriced(unitCost)) return { label: "no price", stale: false, unpriced: true, untracked: false };
  // Priced but never re-costed in-system. We can't confirm its age, but flagging
  // every legacy item as stale is noise — treat it as neutral "not tracked yet".
  if (!priceUpdatedAt) return { label: "not tracked", stale: false, unpriced: false, untracked: true };
  const days = Math.floor((now.getTime() - priceUpdatedAt.getTime()) / 86400000);
  const stale = days >= PRICE_STALE_DAYS;
  let ago: string;
  if (days <= 0) ago = "today";
  else if (days < 30) ago = `${days}d ago`;
  else if (days < 365) ago = `${Math.floor(days / 30)}mo ago`;
  else ago = `${Math.floor(days / 365)}y ago`;
  return { label: `priced ${ago}`, stale, unpriced: false, untracked: false };
}

// A recipe reduced to just what price-coverage needs — item identity, cost, and
// when it was last priced, plus its sub-recipe links so gaps propagate up.
export type RecipePriceNode = {
  id: string;
  // allergenReviewedAt: pass it (even as null) to include allergen/diet review
  // gaps; leave it out and the item is not judged for review.
  items: { itemId: string; unitCost: number; priceUpdatedAt: Date | null; allergenReviewedAt?: Date | null }[];
  components: { childId: string }[];
  // Label checks reach through by-products; prices don't, because a by-product costs nothing.
  byproductUses: ByproductUse[] | undefined;
};

// Allergens and dietary tags must be re-confirmed against the product label
// at least this often (Jeff, 2026-11-26: six months).
export const ALLERGEN_REVIEW_DAYS = 183;

export type AllergenReview = { unreviewed: boolean; stale: boolean; label: string };

export function allergenReview(reviewedAt: Date | null | undefined, now: Date = new Date()): AllergenReview {
  if (!reviewedAt) return { unreviewed: true, stale: false, label: "never reviewed" };
  const days = Math.floor((now.getTime() - reviewedAt.getTime()) / 86400000);
  const stale = days >= ALLERGEN_REVIEW_DAYS;
  const ago = days <= 0 ? "today" : days < 30 ? `${days}d ago` : days < 365 ? `${Math.floor(days / 30)}mo ago` : `${Math.floor(days / 365)}y ago`;
  return { unreviewed: false, stale, label: `reviewed ${ago}` };
}

// Ingredients in a recipe tree that need cost attention: `unpriced` (no cost on
// file — the recipe cost is understated) and `stale` (priced but not re-costed
// within PRICE_STALE_DAYS, or never stamped).
// `unreviewed` / `reviewStale`: allergen & dietary tags never confirmed, or not
// re-confirmed within ALLERGEN_REVIEW_DAYS.
export type PriceGap = { unpriced: Set<string>; stale: Set<string>; unreviewed: Set<string>; reviewStale: Set<string> };
export const emptyGap = (): PriceGap => ({ unpriced: new Set(), stale: new Set(), unreviewed: new Set(), reviewStale: new Set() });

// recipeId -> the price gaps reachable ANYWHERE in its tree: its own ingredients
// plus every nested sub-recipe's, to any depth. This is what makes "ensure all
// items are recently costed" hold for a mother recipe, not just its top layer.
// Mirrors buildCostMap's cycle guard; cycles contribute nothing.
export function buildPriceGapMap(recipes: RecipePriceNode[], now: Date = new Date()): Map<string, PriceGap> {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const cache = new Map<string, PriceGap>();

  function walk(id: string, stack: Set<string>): PriceGap {
    const cached = cache.get(id);
    if (cached) return cached;
    const node = byId.get(id);
    if (!node || stack.has(id)) return emptyGap();
    stack.add(id);
    const gap = emptyGap();
    for (const ri of node.items) {
      if (isUnpriced(ri.unitCost)) gap.unpriced.add(ri.itemId);
      else if (priceFreshness(ri.priceUpdatedAt, ri.unitCost, now).stale) gap.stale.add(ri.itemId);
      if (ri.allergenReviewedAt !== undefined) {
        const review = allergenReview(ri.allergenReviewedAt, now);
        if (review.unreviewed) gap.unreviewed.add(ri.itemId);
        else if (review.stale) gap.reviewStale.add(ri.itemId);
      }
    }
    for (const c of node.components) {
      const cg = walk(c.childId, stack);
      for (const x of cg.unpriced) gap.unpriced.add(x);
      for (const x of cg.stale) gap.stale.add(x);
      for (const x of cg.unreviewed) gap.unreviewed.add(x);
      for (const x of cg.reviewStale) gap.reviewStale.add(x);
    }
    for (const use of node.byproductUses ?? []) {
      const source = walk(use.byproduct.recipeId, stack);
      for (const x of source.unreviewed) gap.unreviewed.add(x);
      for (const x of source.reviewStale) gap.reviewStale.add(x);
    }
    stack.delete(id);
    cache.set(id, gap);
    return gap;
  }

  for (const r of recipes) walk(r.id, new Set());
  return cache;
}

// Union the price gaps of the given root recipes (dishes actually being made)
// and resolve item ids to sorted names — the one call a prep/print surface
// needs to drive a price-check notice. `nameByItemId` supplies display names.
export function priceGapNames(
  recipes: RecipePriceNode[],
  rootIds: Iterable<string>,
  nameByItemId: Map<string, string>,
  now: Date = new Date(),
): { unpriced: string[]; stale: string[]; unreviewed: string[]; reviewStale: string[] } {
  const gapMap = buildPriceGapMap(recipes, now);
  const all = emptyGap();
  for (const id of rootIds) {
    const g = gapMap.get(id);
    if (!g) continue;
    for (const key of ["unpriced", "stale", "unreviewed", "reviewStale"] as const) for (const x of g[key]) all[key].add(x);
  }
  const names = (s: Set<string>) => [...s].map((i) => nameByItemId.get(i) ?? i).sort((a, b) => a.localeCompare(b));
  return { unpriced: names(all.unpriced), stale: names(all.stale), unreviewed: names(all.unreviewed), reviewStale: names(all.reviewStale) };
}

// "Allergen review needed: never reviewed — Ketchup, Molasses; over 6 months — Mayonnaise."
export function allergenReviewText(gaps: { unreviewed: string[]; reviewStale: string[] }): string {
  const parts = [
    gaps.unreviewed.length ? `never reviewed — ${gaps.unreviewed.join(", ")}` : "",
    gaps.reviewStale.length ? `over 6 months — ${gaps.reviewStale.join(", ")}` : "",
  ].filter(Boolean);
  return parts.length ? `${parts.join("; ")}.` : "";
}

// Menu price and food cost use the same recipe yield unit.
export function foodCostPct(costPerUnit: number, menuPrice?: number | null): number | null {
  if (!menuPrice || menuPrice <= 0 || !Number.isFinite(costPerUnit)) return null;
  return (costPerUnit / menuPrice) * 100;
}

export function money(n: number | null | undefined, maximumFractionDigits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: Math.min(2, maximumFractionDigits), // a minimum above the maximum throws
    maximumFractionDigits,
  }).format(n);
}

/**
 * Unit costs for list rows: 2 decimals from $1 up, 3 under $1, and 5 only for
 * tiny per-gram style costs where fewer digits would read as $0.00. Detail views keep money(n, 5).
 */
export function unitMoney(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const size = Math.abs(n);
  return money(n, size >= 1 || size === 0 ? 2 : size >= 0.01 ? 3 : 5);
}

export function pct(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n.toFixed(1)}%`;
}

export function num(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  // trim trailing zeros but keep up to 2 decimals
  return Number(n.toFixed(2)).toString();
}

// Fractional prep demand must not read as a whole batch or round down to 0×.
export function preciseNum(batches: number): string {
  return new Intl.NumberFormat("en-US", { maximumSignificantDigits: 6, useGrouping: false }).format(batches);
}
