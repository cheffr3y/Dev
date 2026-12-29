import { convertIngredientQty, ingredientPurchaseQuantity, orderingYieldPercent, type IngredientMeasure } from "../ingredients/measurements";
import { businessDate } from "../prep/prep-dates";
import { convertQty } from "../recipes/units";
import { countsOrders } from "../menus/custom-menu";
import type { ShoppingRecipeNode } from "../purchasing/shopping";

export type PlanningLine = { id: string; recipeId: string | null; name: string; quantity: number | null; unit: string; notes: string; warning?: string };
export type PlanningSource = {
  id: string; kind: string; name: string; date: string | null; dateLabel: string; time: string;
  destination: string; venueId: string | null; notes: string; href: string; packetHref: string;
  lines: PlanningLine[]; recipes?: ShoppingRecipeNode[];
};
export type PurchasingItem = IngredientMeasure & { id: string; name: string; category: string; unit: string; yieldFactor: number;
  packQty: number | null; packUnit: string | null; packSize: string | null; sku: string | null; vendor: { name: string } | null };
export function planningRange(from: string, to: string) {
  const start = businessDate(from), last = businessDate(to);
  if (last < start || last.getTime() - start.getTime() > 30 * 86400000) throw new Error("Choose an ordered date range of at most 31 days.");
  return { start, end: new Date(last.getTime() + 86400000) };
}

// Each source expands independently; compatible ingredient quantities combine
// only on the purchaser's list. No production work or ledger record is written.
export function buildPurchasingList(sources: PlanningSource[], recipes: ShoppingRecipeNode[], catalog: PurchasingItem[]) {
  const items = new Map(catalog.map(item => [item.id, item]));
  const warnings = new Set<string>();
  type Row = { key: string; itemId: string; name: string; category: string; vendor: string; unit: string; quantity: number; basis: string; yieldPercent: number | null;
    packSize: string | null; sku: string | null; suggestedPacks: number | null; packQtyInUnit: number | null; contributions: Array<{ sourceId: string; event: string; quantity: number }> };
  const rows: Row[] = [];
  const buckets = new Map<string, Row[]>();
  const seen = new Set<string>();
  for (const source of sources) {
    if (seen.has(source.id)) continue;
    seen.add(source.id);
    const byId = new Map((source.recipes ?? recipes).map(recipe => [recipe.id, recipe]));
    for (const line of source.lines) {
      if (line.warning) { warnings.add(`${source.name} / ${line.name}: ${line.warning}`); continue; }
      if (line.quantity === 0) continue;
      const contributions: Array<{ measure?: IngredientMeasure & {unit:string}; legacyFrozen?:boolean; itemId: string; name: string; category: string; quantity: number; unit: string }> = [];
      const visit = (id: string, quantity: number, unit: string, path: Set<string>) => {
        const recipe = byId.get(id);
        if (!recipe) throw new Error("Recipe contents are unavailable; excluded from purchasing totals.");
        if (path.has(id)) throw new Error("Circular sub-recipe link; excluded from purchasing totals.");
        const converted = convertQty(quantity, unit, recipe.yieldUnit);
        if (!unit.trim() || !recipe.yieldUnit.trim() || converted == null || !Number.isFinite(converted) || converted < 0 || !Number.isFinite(recipe.yieldQty) || recipe.yieldQty <= 0)
          throw new Error(`Cannot scale ${quantity} ${unit} to ${recipe.yieldUnit}; excluded from purchasing totals.`);
        if (!recipe.items.length && !recipe.components.length) throw new Error("Recipe build is empty; excluded from purchasing totals.");
        const factor = converted / recipe.yieldQty;
        for (const item of recipe.items) {
          if (!item.unit.trim() || !Number.isFinite(item.quantity) || item.quantity < 0) throw new Error("Ingredient quantity needs review; excluded from purchasing totals.");
          if (item.quantity > 0) contributions.push({ ...item, quantity: item.quantity * factor });
        }
        for (const component of recipe.components) {
          if (component.quantity === 0) continue;
          visit(component.childId, component.quantity * factor, component.unit, new Set(path).add(id));
        }
      };
      try {
        if (!line.recipeId || line.quantity == null || !Number.isFinite(line.quantity) || line.quantity < 0)
          throw new Error("Recipe link or production quantity is missing; excluded from purchasing totals.");
        visit(line.recipeId, line.quantity, line.unit, new Set());
      } catch (error) {
        warnings.add(`${source.name} / ${line.name}: ${(error as Error).message}`);
        continue; // Never publish a partial recipe as its full demand.
      }
      for (const c of contributions) {
        const item = items.get(c.itemId);
        const measure = c.measure ?? item;
        const raw = measure?.measurementReviewedAt && measure.unit ? ingredientPurchaseQuantity(c.quantity,c.unit,{...measure,unit:measure.unit}) : null;
        const converted = item && measure && !c.legacyFrozen ? (measure.measurementReviewedAt ? raw == null ? null : convertIngredientQty(raw,measure.unit??item.unit,item.unit,measure) : convertQty(c.quantity,c.unit,item.unit)) : null;
        const factor = measure?.measurementReviewedAt ? (measure.usableCosting ? measure.yieldFactor??1 : 1) : measure?.yieldFactor??1;
        const validYield = item && Number.isFinite(factor) && factor > 0 && factor <= 1;
        const unit = converted != null && validYield ? item!.unit : c.unit;
        const quantity = converted != null && validYield ? (measure?.measurementReviewedAt ? converted : converted / factor) : c.quantity;
        if (!item || converted == null || !validYield) warnings.add(`${c.name}: purchase-unit conversion or usable yield needs review; shown as recipe-use quantity in ${c.unit}, without a raw-purchase adjustment.`);
        const basis = converted != null && validYield ? "Raw purchase quantity" : "Recipe-use quantity — review";
        const match = buckets.get(c.itemId)?.find(row => row.basis === basis && convertQty(quantity, unit, row.unit) != null);
        const row = match ?? { key: `${c.itemId}:${rows.length}`, itemId: c.itemId, name: c.name, category: c.category,
          vendor: item?.vendor?.name ?? "Unassigned vendor", unit, basis, yieldPercent: null, quantity: 0, packSize: item?.packSize ?? null, sku: item?.sku ?? null,
          suggestedPacks: null, packQtyInUnit: null, contributions: [] };
        const added = convertQty(quantity, unit, row.unit)!;
        row.quantity += added;
        if (basis === "Raw purchase quantity" && measure) row.yieldPercent ??= orderingYieldPercent(c.unit, measure);
        const contribution = row.contributions.find(part => part.sourceId === source.id);
        if (contribution) contribution.quantity += added;
        else row.contributions.push({ sourceId: source.id, event: `${source.name} · ${source.date ?? "Undated"} · ${source.destination}`, quantity: added });
        if (!match) { rows.push(row); buckets.set(c.itemId, [...(buckets.get(c.itemId) ?? []), row]); }
      }
    }
  }
  for (const row of rows) {
    const item = items.get(row.itemId);
    const packQty = row.basis === "Raw purchase quantity" && item?.packQty && item.packUnit ? convertIngredientQty(item.packQty, item.packUnit, row.unit,item) : null;
    row.packQtyInUnit = packQty && packQty > 0 ? packQty : null;
    row.suggestedPacks = packQty && packQty > 0 ? Math.ceil(Math.round(row.quantity / packQty * 1e9) / 1e9) : null;
    if ((buckets.get(row.itemId)?.length ?? 0) > 1) warnings.add(`${row.name}: incompatible unit families are listed separately; resolve before ordering.`);
  }
  rows.sort((a, b) => a.vendor.localeCompare(b.vendor) || a.category.localeCompare(b.category) || a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit));
  return { rows, warnings: [...warnings].sort(), sourceCount: seen.size };
}

// Roadmap 4.3: a dated Custom Menu feeds Production like a banquet. Recipe lines use the menu's own
// amounts (per guest × headcount, or a fixed total); a purchased item (buns) becomes a one-item stand-in
// recipe for this source only, so it lands on the order list in its own unit. A line with no amount is
// reported, never counted as zero.
export type PlanningCustomMenu = {
  id: string; name: string; date: Date; serviceTime: string | null; serviceNotes: string | null; guestCount: number; style?: string | null;
  venueId: string | null; venue: { name: string } | null;
  items: Array<{ id: string; recipeId: string | null; role?: string | null; menuTitle: string | null; menuDescription: string | null;
    portionQty: number | null; portionUnit: string | null; totalQty: number | null; totalUnit: string | null; expectedOrders?: number | null;
    recipe: { name: string; yieldUnit: string } | null; item: { id: string; name: string; category: string; unit: string } | null }>;
};
export function customMenuPlanningSource(menu: PlanningCustomMenu, recipes: ShoppingRecipeNode[]): PlanningSource {
  const stand: ShoppingRecipeNode[] = [];
  // À la carte dishes, and a ticketed dinner's choices and extras: orders × portion; with no count there is nothing to make yet.
  const amount = (line: PlanningCustomMenu["items"][number], fallbackUnit: string) => {
    if (countsOrders(menu.style, line.role)) return { qty: Math.max(0, line.expectedOrders ?? 0) * Math.max(0, line.portionQty ?? 0), unit: line.portionUnit || fallbackUnit };
    if (line.totalQty != null && line.totalQty > 0) return { qty: line.totalQty, unit: line.totalUnit || fallbackUnit };
    return { qty: Math.max(0, menu.guestCount) * (line.portionQty ?? 0), unit: line.portionUnit || fallbackUnit };
  };
  const lines: PlanningLine[] = menu.items.map(line => {
    const name = line.menuTitle || line.recipe?.name || line.item?.name || "Menu line";
    const missing = "No amount set on the custom menu; excluded from purchasing totals.";
    if (line.recipeId) {
      const { qty, unit } = amount(line, line.recipe?.yieldUnit ?? "");
      return { id: line.id, recipeId: line.recipeId, name, quantity: qty, unit, notes: line.menuDescription || "", ...(qty > 0 ? {} : { warning: missing }) };
    }
    if (!line.item) return { id: line.id, recipeId: null, name, quantity: null, unit: "", notes: "", warning: "Purchased item not found; excluded from purchasing totals." };
    const { qty, unit } = amount(line, line.item.unit);
    const id = `custom-menu-item:${line.id}`;
    stand.push({ id, yieldQty: 1, yieldUnit: unit, items: [{ itemId: line.item.id, name: line.item.name, category: line.item.category, quantity: 1, unit }], components: [] });
    return { id: line.id, recipeId: id, name, quantity: qty, unit, notes: line.menuDescription || "", ...(qty > 0 ? {} : { warning: missing }) };
  });
  return {
    id: `custom-menu:${menu.id}`, kind: "Custom Menu", name: menu.name, date: menu.date.toISOString().slice(0, 10), dateLabel: "Service date",
    time: menu.serviceTime || "Service time to confirm", destination: menu.venue?.name || "Venue to confirm", venueId: menu.venueId,
    notes: menu.serviceNotes || "", href: `/custom-menus/${menu.id}`, packetHref: `/custom-menus/${menu.id}/packet`, lines,
    ...(stand.length ? { recipes: [...recipes, ...stand] } : {}),
  };
}
