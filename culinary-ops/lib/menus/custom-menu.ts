// Custom Menus — costing for a one-off menu built for a single occasion.
//
// A menu is either:
//   • à la carte — every dish is costed per plate (one portion) and priced on
//     its own, giving food cost %, margin and the price that hits the target.
//     A forecast of plates sold (optional) sets prep and pull-list amounts;
//   • per guest  — a banquet or prix fixe, costed as guests × portion and
//     priced per guest.
//
// Each line links to a saved recipe (a dish or a sub-recipe served on its own,
// such as a sauce) or to a purchased raw ingredient (buns, chips, pickles).
// Its quantity is either:
//   • per guest — guestCount × portionQty, in portionUnit; or
//   • fixed     — totalQty in totalUnit, which replaces the per-guest amount.
// The quantity must convert to the recipe's yield unit (or, for a raw
// ingredient, to its purchase unit using the same pack/each/density rules as
// recipe costing). A quantity that does not convert is never guessed: the line
// is left out of the totals, the shopping list and the recipe guide, and is
// reported for review.
//
// Costs reuse buildBanquetPlan so nested sub-recipes, yield conversions and
// the pull list match the rest of the app. A raw ingredient line is costed as
// a one-ingredient virtual recipe yielding one of the requested unit.

import { buildBanquetPlan, type BanquetLine, type BanquetRecipeRow } from "../banquets/banquet";
import { componentBatchFactor, priceGapNames } from "../recipes/costing";
import { convertQty, unitLabel } from "../recipes/units";
import { ALLERGENS, effectiveAllergens, guestAllergenLabels, parseAllergens, type AllergenNode } from "../recipes/allergens";
import { effectiveDiet, parseDiet, type DietNode, type EffectiveDiet } from "../recipes/diet";
import { recipePurchaseQuantity, type IngredientMeasure } from "../ingredients/measurements";
import type { ShoppingList } from "../purchasing/shopping";

export const CUSTOM_MENU_STATUSES = ["DRAFT", "CONFIRMED", "COMPLETE", "ARCHIVED"] as const;
export type CustomMenuStatus = (typeof CUSTOM_MENU_STATUSES)[number];

export const CUSTOM_MENU_STYLES = ["A_LA_CARTE", "PER_GUEST"] as const;
export type CustomMenuStyle = (typeof CUSTOM_MENU_STYLES)[number];
export const STYLE_TEXT: Record<CustomMenuStyle, { label: string; detail: string }> = {
  A_LA_CARTE: { label: "À la carte", detail: "Each dish has its own price. Shows plate cost, food cost % and margin per dish." },
  PER_GUEST: { label: "Per guest (banquet / prix fixe)", detail: "One price per guest. Costs every dish as guests × portion." },
};
export function isALaCarte(menu: { style?: string | null }) {
  return menu.style === "A_LA_CARTE";
}

export const CUSTOM_MENU_SECTIONS = ["Passed", "Starters", "Mains", "Sides", "Sauces & Condiments", "Bread", "Dessert", "Beverages"];

export type CustomMenuHeader = {
  style?: string | null; // CustomMenuStyle; anything else is per guest
  guestCount: number;
  pricePerGuest: number | null;
  targetFcp: number;
};

export type CustomMenuRawItem = IngredientMeasure & {
  id: string;
  name: string;
  category: string;
  unit: string;
  unitCost: number;
  priceUpdatedAt: Date | null;
  diet?: string | null;
  allergens: string | null;
};

export type CustomMenuLine = {
  id: string;
  recipeId: string | null;
  itemId?: string | null;
  item?: CustomMenuRawItem | null;
  section: string;
  menuTitle: string | null;
  menuDescription: string | null;
  portionQty: number | null;
  portionUnit: string | null;
  totalQty: number | null;
  totalUnit: string | null;
  menuPrice?: number | null; // à la carte: price of one portion
  expectedOrders?: number | null; // à la carte: forecast plates sold
  sortOrder: number;
};

export type CustomMenuRecipe = BanquetRecipeRow & {
  name: string;
  menuPrice?: number | null; // the recipe's own sell price per yield unit
  items: Array<BanquetRecipeRow["items"][number]>;
};

export type QuantityMode = "fixed" | "per-guest" | "orders";
export type LineIssue = "no-portion" | "no-quantity" | "no-guests" | "unit-mismatch" | "no-yield" | "missing-recipe" | "missing-item" | "no-price-unit";

export type CustomMenuRow = CustomMenuLine & {
  kind: "recipe" | "item";
  title: string;
  recipeName: string; // recipe name, or ingredient name for a raw line
  itemAllergens: string[] | null; // raw lines only; recipe lines inherit through the recipe tree
  yieldQty: number;
  yieldUnit: string;
  mode: QuantityMode;
  qty: number; // total amount to produce, in `unit`
  unit: string;
  batches: number; // full recipe batches to make
  cost: number | null; // null when the amount can't be costed
  costPerGuest: number | null;
  issue: LineIssue | null;
  costComplete: boolean; // shared completeness rule; false for lines with an issue
  // Per plate: the cost of one portion, whatever the headcount or forecast.
  portionCost: number | null; // null without a usable portion
  portionCostComplete: boolean;
  price: number | null; // menu price of one portion: the line's own, or the recipe's
  priceSource: "menu" | "recipe" | null;
  recipePrice: number | null; // the recipe's saved sell price for this portion, if any
  fcp: number | null; // portion cost ÷ price
  margin: number | null; // price − portion cost
  priceAtTarget: number | null; // portion cost ÷ target food cost
  orders: number | null; // à la carte forecast
};

export type CustomMenuSection = { name: string; rows: CustomMenuRow[] };

export type CustomMenuPlan = {
  rows: CustomMenuRow[];
  sections: CustomMenuSection[];
  totalCost: number;
  costPerGuest: number | null;
  revenue: number | null;
  fcp: number | null; // food cost % of revenue
  overTarget: boolean;
  costedRecipeIds: string[]; // dishes included in totals/guides
  shoppingList: ShoppingList;
  priceGaps: { unpriced: string[]; stale: string[]; unreviewed: string[]; reviewStale: string[] };
  issueCount: number;
  completeDishes: number; // dishes whose cost is complete, not just calculable
  costComplete: boolean;
  aLaCarte: boolean;
  // À la carte: plain average of each priced dish's food cost %, and how many
  // priced dishes are over the target.
  pricedDishes: number;
  averageFcp: number | null;
  overTargetDishes: number;
};

export const ISSUE_TEXT: Record<LineIssue, string> = {
  "no-portion": "Enter a portion size to cost one plate.",
  "no-quantity": "Enter a portion per guest or a fixed total.",
  "no-guests": "Set the guest count, or give this dish a fixed total.",
  "unit-mismatch": "This amount doesn't convert to the recipe's yield unit. Use a matching unit.",
  "no-yield": "The recipe has no usable yield. Fix the recipe before costing.",
  "missing-recipe": "The linked recipe no longer exists.",
  "missing-item": "The linked ingredient no longer exists.",
  "no-price-unit": "This amount doesn't convert to the ingredient's purchase unit. Use a matching unit or review its measurements.",
};

const RAW_PREFIX = "raw-item:";

// Units a raw ingredient can be portioned in, matching how recipe costing
// converts it (reviewed measurements unlock each/pack/density bridges).
export function rawItemUnits(item: IngredientMeasure & { unit: string }, candidates: string[]): string[] {
  return [...new Set([item.unit, item.eachLabel || "", ...candidates])].filter((unit) => unit && recipePurchaseQuantity(1, unit, item) != null);
}

// The amount a line asks for, before checking it against the recipe. À la
// carte: forecast plates × portion (zero until a forecast is entered).
export function lineQuantity(line: Pick<CustomMenuLine, "portionQty" | "portionUnit" | "totalQty" | "totalUnit" | "expectedOrders">, guestCount: number, fallbackUnit: string, aLaCarte = false) {
  if (aLaCarte) {
    const orders = Math.max(0, line.expectedOrders ?? 0);
    return { mode: "orders" as const, qty: orders * Math.max(0, line.portionQty ?? 0), unit: line.portionUnit || fallbackUnit };
  }
  if (line.totalQty != null && line.totalQty > 0) {
    return { mode: "fixed" as const, qty: line.totalQty, unit: line.totalUnit || fallbackUnit };
  }
  const portion = line.portionQty ?? 0;
  return { mode: "per-guest" as const, qty: Math.max(0, guestCount) * portion, unit: line.portionUnit || fallbackUnit };
}

function sortLines<T extends { sortOrder: number; id: string }>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

export function buildCustomMenuPlan(
  menu: CustomMenuHeader,
  lines: CustomMenuLine[],
  recipes: CustomMenuRecipe[],
  now: Date = new Date(),
): CustomMenuPlan {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const guests = Math.max(0, menu.guestCount);
  const aLaCarte = isALaCarte(menu);

  // Two costings share one catalog: the amounts to produce (totals, recipes,
  // pull list) and one portion of each dish (plate cost, food cost %).
  const costable: Array<{ index: number; line: BanquetLine }> = [];
  const portionCostable: Array<{ index: number; line: BanquetLine }> = [];
  const virtualRecipes: CustomMenuRecipe[] = [];
  const portionOf = (line: CustomMenuLine) => (line.portionQty != null && line.portionQty > 0 ? line.portionQty : 0);
  const rows: CustomMenuRow[] = sortLines(lines).map((line, index) => {
    const portion = portionOf(line);
    const perPlate = { portionCost: null, portionCostComplete: false, price: null, priceSource: null, recipePrice: null, fcp: null, margin: null, priceAtTarget: null, orders: aLaCarte ? line.expectedOrders ?? null : null } as const;
    if (line.recipeId == null) {
      // Raw ingredient: cost it as a virtual recipe that yields 1 of the unit.
      const item = line.item ?? null;
      const { mode, qty, unit } = lineQuantity(line, guests, item?.unit ?? "", aLaCarte);
      let issue: LineIssue | null = null;
      if (!item) issue = "missing-item";
      else if (aLaCarte && portion <= 0) issue = "no-portion";
      else if (mode === "per-guest" && portion <= 0) issue = "no-quantity";
      else if (mode === "per-guest" && guests <= 0) issue = "no-guests";
      else if (recipePurchaseQuantity(1, unit, item) == null) issue = "no-price-unit";
      if (!issue && item) {
        const id = `${RAW_PREFIX}${line.id}`;
        virtualRecipes.push({ id, name: item.name, yieldQty: 1, yieldUnit: unit, items: [{ quantity: 1, unit, item }], components: [] });
        if (qty > 0) costable.push({ index, line: { recipeId: id, recipeName: item.name, orderedQty: qty, unit } });
      }
      const portionUnit = line.portionUnit || item?.unit || "";
      if (item && portion > 0 && recipePurchaseQuantity(1, portionUnit, item) != null) {
        const id = `${RAW_PREFIX}portion:${line.id}`;
        virtualRecipes.push({ id, name: item.name, yieldQty: 1, yieldUnit: portionUnit, items: [{ quantity: 1, unit: portionUnit, item }], components: [] });
        portionCostable.push({ index, line: { recipeId: id, recipeName: item.name, orderedQty: portion, unit: portionUnit } });
      }
      const keys = item ? new Set(parseAllergens(item.allergens)) : null;
      return {
        ...line, kind: "item" as const,
        title: line.menuTitle || item?.name || "Missing ingredient",
        recipeName: item?.name ?? "Missing ingredient",
        itemAllergens: keys ? ALLERGENS.filter((a) => keys.has(a.key)).map((a) => a.key) : null,
        yieldQty: 1, yieldUnit: unit, mode, qty, unit,
        batches: issue ? 0 : qty, cost: null, costPerGuest: null, issue, costComplete: false, ...perPlate,
      };
    }
    const recipe = byId.get(line.recipeId);
    const yieldUnit = recipe?.yieldUnit ?? "";
    const yieldQty = recipe?.yieldQty ?? 0;
    const { mode, qty, unit } = lineQuantity(line, guests, yieldUnit, aLaCarte);
    let issue: LineIssue | null = null;
    if (!recipe) issue = "missing-recipe";
    else if (yieldQty <= 0) issue = "no-yield";
    else if (aLaCarte && portion <= 0) issue = "no-portion";
    else if (mode === "per-guest" && portion <= 0) issue = "no-quantity";
    else if (mode === "per-guest" && guests <= 0) issue = "no-guests";
    else if (convertQty(1, unit, yieldUnit) == null) issue = "unit-mismatch";

    const batches = issue || qty <= 0 ? 0 : componentBatchFactor(qty, unit, yieldQty, yieldUnit).batches;
    if (!issue && recipe && qty > 0) costable.push({ index, line: { recipeId: recipe.id, recipeName: recipe.name, orderedQty: qty, unit } });
    const portionUnit = line.portionUnit || yieldUnit;
    const portionInYield = recipe && yieldQty > 0 && portion > 0 ? convertQty(portion, portionUnit, yieldUnit) : null;
    if (recipe && portionInYield != null) portionCostable.push({ index, line: { recipeId: recipe.id, recipeName: recipe.name, orderedQty: portion, unit: portionUnit } });
    // The recipe's own sell price is per yield unit; use it for a portion that converts.
    const recipePrice = recipe?.menuPrice != null && recipe.menuPrice > 0 && portionInYield != null ? recipe.menuPrice * portionInYield : null;
    return {
      ...line,
      kind: "recipe" as const,
      title: line.menuTitle || recipe?.name || "Missing recipe",
      recipeName: recipe?.name ?? "Missing recipe",
      itemAllergens: null,
      yieldQty,
      yieldUnit,
      mode,
      qty,
      unit,
      batches,
      cost: null,
      costPerGuest: null,
      costComplete: false,
      issue,
      ...perPlate,
      price: recipePrice,
      recipePrice,
      priceSource: recipePrice != null ? "recipe" as const : null,
    };
  });

  const allRecipes = virtualRecipes.length ? [...recipes, ...virtualRecipes] : recipes;
  const plan = buildBanquetPlan(costable.map((c) => c.line), allRecipes);
  costable.forEach((c, i) => {
    const cost = plan.lineCosts[i].cost;
    rows[c.index].cost = cost;
    rows[c.index].costComplete = plan.lineCosts[i].complete;
    rows[c.index].costPerGuest = !aLaCarte && guests > 0 ? cost / guests : null;
  });
  const portions = buildBanquetPlan(portionCostable.map((c) => c.line), allRecipes);
  portionCostable.forEach((c, i) => {
    rows[c.index].portionCost = portions.lineCosts[i].cost;
    rows[c.index].portionCostComplete = portions.lineCosts[i].complete;
  });
  const target = menu.targetFcp > 0 ? menu.targetFcp / 100 : null;
  for (const row of rows) {
    if (row.menuPrice != null && row.menuPrice > 0) { row.price = row.menuPrice; row.priceSource = "menu"; }
    if (row.portionCost == null) continue;
    if (row.price != null && row.price > 0) {
      row.fcp = (row.portionCost / row.price) * 100;
      row.margin = row.price - row.portionCost;
    }
    if (target) row.priceAtTarget = row.portionCost / target;
    // À la carte, a dish without a forecast is complete once its plate is.
    if (aLaCarte && !row.issue && row.qty <= 0) row.costComplete = row.portionCostComplete;
  }

  const sections: CustomMenuSection[] = [];
  for (const row of rows) {
    const name = row.section.trim() || "Main";
    let section = sections.find((s) => s.name === name);
    if (!section) sections.push((section = { name, rows: [] }));
    section.rows.push(row);
  }

  const totalCost = plan.totalCost;
  // A food-cost % needs every dish fully costed; an estimate never reads as a margin.
  const allComplete = rows.length > 0 && rows.every((row) => row.costComplete);
  // À la carte revenue is the forecast: plates × price, for dishes with both.
  const forecast = rows.filter((row) => row.cost != null && row.orders != null && row.orders > 0);
  const revenue = aLaCarte
    ? (forecast.length > 0 && forecast.every((row) => row.price != null && row.price > 0) ? forecast.reduce((sum, row) => sum + row.orders! * row.price!, 0) : null)
    : menu.pricePerGuest != null && menu.pricePerGuest > 0 && guests > 0 ? menu.pricePerGuest * guests : null;
  const fcp = revenue && allComplete ? (totalCost / revenue) * 100 : null;
  const priced = rows.filter((row) => row.fcp != null);
  const costedIds = [...new Set(costable.map((c) => c.line.recipeId))];
  const costedRecipeIds = costedIds.filter((id) => !id.startsWith(RAW_PREFIX));

  const nameByItemId = new Map<string, string>();
  for (const recipe of allRecipes) for (const { item } of recipe.items) nameByItemId.set(item.id, item.name);
  const priceGaps = priceGapNames(
    allRecipes.map((recipe) => ({
      id: recipe.id,
      items: recipe.items.map(({ item }) => ({ itemId: item.id, unitCost: item.unitCost, priceUpdatedAt: item.priceUpdatedAt, allergenReviewedAt: item.allergenReviewedAt })),
      components: recipe.components,
    })),
    costedIds,
    nameByItemId,
    now,
  );

  return {
    rows,
    sections,
    totalCost,
    costPerGuest: !aLaCarte && guests > 0 ? totalCost / guests : null,
    revenue,
    fcp,
    overTarget: fcp != null && fcp > menu.targetFcp,
    costedRecipeIds,
    shoppingList: plan.shoppingList,
    priceGaps,
    issueCount: rows.filter((row) => row.issue).length,
    completeDishes: rows.filter((row) => row.costComplete).length,
    costComplete: allComplete,
    aLaCarte,
    pricedDishes: priced.length,
    averageFcp: priced.length ? priced.reduce((sum, row) => sum + row.fcp!, 0) / priced.length : null,
    overTargetDishes: priced.filter((row) => row.fcp! > menu.targetFcp).length,
  };
}

// Recorded allergen keys for a line: a raw ingredient's own tags, or a
// recipe's tags inherited through its ingredients and sub-recipes. Null when
// the line has no linked source to read.
export function rowAllergenKeys(row: Pick<CustomMenuRow, "kind" | "recipeId" | "itemAllergens">, byId: Map<string, AllergenNode>): string[] | null {
  if (row.kind === "item") return row.itemAllergens;
  return row.recipeId && byId.has(row.recipeId) ? effectiveAllergens(row.recipeId, byId) : null;
}

// "6 oz per guest × 120 = 720 oz", "Fixed total: 2 gal", or à la carte
// "1 servings per plate × 60 orders = 60 servings".
export function describeQuantity(row: Pick<CustomMenuRow, "mode" | "portionQty" | "qty" | "unit"> & { orders?: number | null }, guestCount: number, fmt: (n: number) => string): string {
  if (row.mode === "fixed") return `Fixed total: ${fmt(row.qty)} ${unitLabel(row.unit)}`;
  if (!row.portionQty) return "No portion set";
  if (row.mode === "orders") {
    const plate = `${fmt(row.portionQty)} ${unitLabel(row.unit)} per plate`;
    return row.orders && row.orders > 0 ? `${plate} × ${fmt(row.orders)} orders = ${fmt(row.qty)} ${unitLabel(row.unit)}` : `${plate} · no order forecast`;
  }
  return `${fmt(row.portionQty)} ${unitLabel(row.unit)} per guest × ${fmt(guestCount)} = ${fmt(row.qty)} ${unitLabel(row.unit)}`;
}

// Date-only values are stored at UTC midnight; render them in UTC so the
// calendar day never shifts with the server or viewer time zone.
export function formatMenuDate(date: Date | null, style: "long" | "short" = "long"): string | null {
  if (!date) return null;
  return date.toLocaleDateString("en-US", style === "long"
    ? { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }
    : { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// Every dish gets a line: a blank would read as "allergen-free" to a guest.
// No tags recorded is not the same as none present, so it says so.
export function allergenText(keys: string[] | null) {
  return keys?.length ? `Contains: ${guestAllergenLabels(keys).join(", ")}` : "Allergens not recorded — ask the kitchen";
}

// Vegan / vegetarian for a menu line: a raw item reads its own tag; a recipe
// rolls up through its ingredients and sub-recipes (or the chef's override).
export function rowDiet(row: Pick<CustomMenuRow, "kind" | "recipeId" | "item" | "recipeName">, byId: Map<string, DietNode>): EffectiveDiet {
  if (row.kind === "item") {
    const diet = parseDiet(row.item?.diet);
    return { diet, overridden: false, untagged: diet ? [] : [row.recipeName] };
  }
  return row.recipeId && byId.has(row.recipeId) ? effectiveDiet(row.recipeId, byId) : { diet: null, overridden: false, untagged: [] };
}
