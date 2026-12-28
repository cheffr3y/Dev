// Custom Menus — costing for a one-off menu built for a single occasion.
//
// A menu is either:
//   • à la carte — every dish is costed per plate (one portion) and priced on
//     its own, giving food cost %, margin and the price that hits the target.
//     A forecast of plates sold (optional) sets prep and pull-list amounts;
//   • per guest  — a banquet, costed as guests × portion and priced per guest;
//   • ticketed   — one ticket price. Each dish is included for everyone, a
//     choice (the guest picks one per section) or a prepaid extra sold on top.
//     The ticket is priced on its costliest combination: included dishes plus
//     the most expensive option in every choice section.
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

import { isUpcomingPlan } from "../prep/prep-dates";
import { buildBanquetPlan, type BanquetLine, type BanquetRecipeRow } from "../banquets/banquet";
import { componentBatchFactor } from "../recipes/costing";
import { dishGapNames } from "../ingredients/ingredient-scope";
import { convertQty, unitLabel } from "../recipes/units";
import { ALLERGENS, effectiveAllergens, guestAllergenLabels, parseAllergens, type AllergenNode } from "../recipes/allergens";
import { effectiveDiet, parseDiet, type DietNode, type EffectiveDiet } from "../recipes/diet";
import { recipePurchaseQuantity, type IngredientMeasure } from "../ingredients/measurements";
import type { ShoppingList } from "../purchasing/shopping";

export const CUSTOM_MENU_STATUSES = ["DRAFT", "CONFIRMED", "COMPLETE", "ARCHIVED"] as const;
export type CustomMenuStatus = (typeof CUSTOM_MENU_STATUSES)[number];

export const CUSTOM_MENU_STYLES = ["A_LA_CARTE", "PER_GUEST", "TICKETED"] as const;
export type CustomMenuStyle = (typeof CUSTOM_MENU_STYLES)[number];
export const STYLE_TEXT: Record<CustomMenuStyle, { label: string; detail: string }> = {
  A_LA_CARTE: { label: "À la carte", detail: "Each dish has its own price. Shows plate cost, food cost % and margin per dish." },
  PER_GUEST: { label: "Per guest (banquet)", detail: "One price per guest. Everyone gets every dish: guests × portion." },
  TICKETED: { label: "Ticketed dinner", detail: "One ticket price: included courses, a choice of entree or dessert, and prepaid extras sold on top." },
};
export function isALaCarte(menu: { style?: string | null }) {
  return menu.style === "A_LA_CARTE";
}

export function menuStyle(style: string | null | undefined): CustomMenuStyle {
  return CUSTOM_MENU_STYLES.find((known) => known === style) ?? "PER_GUEST";
}

export const DISH_ROLES = ["INCLUDED", "CHOICE", "EXTRA"] as const;
export type DishRole = (typeof DISH_ROLES)[number];
export const ROLE_TEXT: Record<DishRole, { label: string; detail: string }> = {
  INCLUDED: { label: "Included", detail: "Every guest gets it." },
  CHOICE: { label: "Guest picks one", detail: "One pick per guest from all the choices in the same section." },
  EXTRA: { label: "Prepaid extra", detail: "Sold on top of the ticket at its own price." },
};
export function dishRole(role: string | null | undefined): DishRole {
  return DISH_ROLES.find((known) => known === role) ?? "INCLUDED";
}

// Whether a line's amount follows its own order count rather than the guest
// count: every à la carte dish, and a ticketed dinner's choices and extras.
export function countsOrders(style: string | null | undefined, role: string | null | undefined): boolean {
  const menu = menuStyle(style);
  return menu === "A_LA_CARTE" || (menu === "TICKETED" && dishRole(role) !== "INCLUDED");
}

// Whether a menu's amounts depend on a headcount: ticketed dinners always; à la carte never (its amounts
// follow expected orders); per guest only when some dish has no fixed total.
export function needsGuestCount(menu: { style?: string | null; items: Array<{ totalQty: number | null }> }): boolean {
  const style = menuStyle(menu.style);
  if (style !== "PER_GUEST") return style === "TICKETED";
  return menu.items.some((line) => !(line.totalQty != null && line.totalQty > 0));
}

export function expectedOrdersTotal(items: Array<{ expectedOrders?: number | null }>): number {
  return items.reduce((sum, line) => sum + Math.max(0, line.expectedOrders ?? 0), 0);
}

export const CUSTOM_MENU_SECTIONS = ["Passed", "Starters", "Mains", "Sides", "Sauces & Condiments", "Bread", "Dessert", "Beverages"];
// Other everyday names for a course. They keep the chef's wording and sort with that course.
const COURSE_ALSO: Record<string, string> = {
  "entree": "Mains", "entrees": "Mains", "entrée": "Mains", "entrées": "Mains", "desserts": "Dessert",
  "appetizer": "Starters", "appetizers": "Starters", "breads": "Bread", "sauces": "Sauces & Condiments", "drinks": "Beverages",
};

/** One name per course: "Main" (the column default), "mains" and "Mains" are the same section. */
export function sectionName(section: string): string {
  const name = section.trim();
  if (!name || name.toLowerCase() === "main") return "Mains";
  return CUSTOM_MENU_SECTIONS.find((known) => known.toLowerCase() === name.toLowerCase()) ?? name;
}

/**
 * Course order, then the chef's own section names in the order they appear. Once sections have been
 * moved, the saved order leads. A course added later goes in ahead of the next course; anything else
 * goes last.
 */
export function orderSections(sections: string[], saved: string[] = []): string[] {
  const course = (name: string) => CUSTOM_MENU_SECTIONS.indexOf(COURSE_ALSO[name.toLowerCase()] ?? name);
  const rank = (name: string) => (course(name) < 0 ? CUSTOM_MENU_SECTIONS.length : course(name));
  const names = [...new Set(sections.map(sectionName))].sort((a, b) => rank(a) - rank(b));
  const order = [...new Set(saved.map(sectionName))].filter((name) => names.includes(name));
  for (const name of names) if (!order.includes(name)) {
    const later = course(name) < 0 ? -1 : order.findIndex((other) => course(other) > course(name));
    if (later < 0) order.push(name); else order.splice(later, 0, name);
  }
  return order;
}

export type CustomMenuHeader = {
  style?: string | null; // CustomMenuStyle; anything else is per guest
  guestCount: number;
  pricePerGuest: number | null;
  targetFcp: number;
  sectionOrder?: string[]; // empty = course order
};

export type CustomMenuRawItem = IngredientMeasure & {
  id: string;
  name: string;
  category: string;
  unit: string;
  unitCost: number;
  priceUpdatedAt: Date | null;
  allergenReviewedAt?: Date | null;
  diet?: string | null;
  allergens: string | null;
};

export type CustomMenuLine = {
  id: string;
  recipeId: string | null;
  itemId?: string | null;
  item?: CustomMenuRawItem | null;
  section: string;
  role?: string | null; // DishRole; ticketed dinners only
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

export type TicketChoice = {
  row: CustomMenuRow;
  ticketCost: number | null; // the ticket when a guest picks this: included + this + the costliest option in every other choice section
  priceAtTarget: number | null;
  fcp: number | null; // at the ticket price
  margin: number | null; // ticket price − ticketCost
};
export type TicketGroup = { section: string; choices: TicketChoice[]; picked: number };
export type TicketPlan = {
  included: Array<{ row: CustomMenuRow; perTicket: number | null }>;
  includedCost: number | null;
  groups: TicketGroup[];
  extras: CustomMenuRow[];
  uncosted: string[]; // dishes that stop the ticket from being costed
  complete: boolean; // every ticket dish is fully costed (extras aside)
  highCost: number | null; // the costliest combination a guest can pick
  lowCost: number | null;
  priceAtTarget: number | null; // highCost ÷ target food cost
  suggestedPrice: number | null; // the same, rounded up to a whole dollar
  highFcp: number | null; // food cost % of the ticket price, costliest combination
  lowFcp: number | null;
  picksMatch: boolean; // every choice section's picks add up to the guest count
  mixCost: number | null; // average ticket cost at the entered picks
  mixFcp: number | null;
  ticketSales: number | null;
  extrasCost: number;
  extrasSales: number | null; // null while a sold extra has no price
};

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
  ticket: TicketPlan | null; // ticketed dinners only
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

// The amount a line asks for, before checking it against the recipe. Lines that
// follow orders (see countsOrders): orders × portion, zero until entered.
export function lineQuantity(line: Pick<CustomMenuLine, "portionQty" | "portionUnit" | "totalQty" | "totalUnit" | "expectedOrders">, guestCount: number, fallbackUnit: string, byOrders = false) {
  if (byOrders) {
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
  const ticketed = menuStyle(menu.style) === "TICKETED";

  // Two costings share one catalog: the amounts to produce (totals, recipes,
  // pull list) and one portion of each dish (plate cost, food cost %).
  const costable: Array<{ index: number; line: BanquetLine }> = [];
  const portionCostable: Array<{ index: number; line: BanquetLine }> = [];
  const virtualRecipes: CustomMenuRecipe[] = [];
  const portionOf = (line: CustomMenuLine) => (line.portionQty != null && line.portionQty > 0 ? line.portionQty : 0);
  // Sorted once here, so the screen, the packet and the proposal always agree.
  const byDish = sortLines(lines).map((line) => ({ ...line, section: sectionName(line.section) }));
  const order = orderSections(byDish.map((line) => line.section), menu.sectionOrder);
  const inOrder = byDish.sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
  const rows: CustomMenuRow[] = inOrder.map((line, index) => {
    const portion = portionOf(line);
    const byOrders = countsOrders(menu.style, line.role);
    const perPlate = { portionCost: null, portionCostComplete: false, price: null, priceSource: null, recipePrice: null, fcp: null, margin: null, priceAtTarget: null, orders: byOrders ? line.expectedOrders ?? null : null } as const;
    if (line.recipeId == null) {
      // Raw ingredient: cost it as a virtual recipe that yields 1 of the unit.
      const item = line.item ?? null;
      const { mode, qty, unit } = lineQuantity(line, guests, item?.unit ?? "", byOrders);
      let issue: LineIssue | null = null;
      if (!item) issue = "missing-item";
      else if (byOrders && portion <= 0) issue = "no-portion";
      else if (mode === "per-guest" && portion <= 0) issue = "no-quantity";
      else if (mode === "per-guest" && guests <= 0 && !ticketed) issue = "no-guests";
      else if (recipePurchaseQuantity(1, unit, item) == null) issue = "no-price-unit";
      if (!issue && item) {
        const id = `${RAW_PREFIX}${line.id}`;
        virtualRecipes.push({ id, name: item.name, yieldQty: 1, yieldUnit: unit, items: [{ quantity: 1, unit, item }], components: [], byproductUses: undefined });
        if (qty > 0) costable.push({ index, line: { recipeId: id, recipeName: item.name, orderedQty: qty, unit } });
      }
      const portionUnit = line.portionUnit || item?.unit || "";
      if (item && portion > 0 && recipePurchaseQuantity(1, portionUnit, item) != null) {
        const id = `${RAW_PREFIX}portion:${line.id}`;
        virtualRecipes.push({ id, name: item.name, yieldQty: 1, yieldUnit: portionUnit, items: [{ quantity: 1, unit: portionUnit, item }], components: [], byproductUses: undefined });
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
    const { mode, qty, unit } = lineQuantity(line, guests, yieldUnit, byOrders);
    let issue: LineIssue | null = null;
    if (!recipe) issue = "missing-recipe";
    else if (yieldQty <= 0) issue = "no-yield";
    else if (byOrders && portion <= 0) issue = "no-portion";
    else if (mode === "per-guest" && portion <= 0) issue = "no-quantity";
    else if (mode === "per-guest" && guests <= 0 && !ticketed) issue = "no-guests";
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
    rows[c.index].costPerGuest = rows[c.index].mode !== "orders" && guests > 0 ? cost / guests : null;
  });
  const portions = buildBanquetPlan(portionCostable.map((c) => c.line), allRecipes);
  portionCostable.forEach((c, i) => {
    rows[c.index].portionCost = portions.lineCosts[i].cost;
    rows[c.index].portionCostComplete = portions.lineCosts[i].complete;
  });
  const target = menu.targetFcp > 0 ? menu.targetFcp / 100 : null;
  for (const row of rows) {
    // Included dishes and choices are covered by the ticket; only extras have a price.
    if (ticketed && dishRole(row.role) !== "EXTRA") { row.price = null; row.priceSource = null; }
    else if (row.menuPrice != null && row.menuPrice > 0) { row.price = row.menuPrice; row.priceSource = "menu"; }
    if (row.portionCost == null) continue;
    if (row.price != null && row.price > 0) {
      row.fcp = (row.portionCost / row.price) * 100;
      row.margin = row.price - row.portionCost;
    }
    if (target) row.priceAtTarget = row.portionCost / target;
    // A dish with nothing to make yet is complete once its plate is.
    if (!row.issue && row.qty <= 0) row.costComplete = row.portionCostComplete;
  }

  const sections: CustomMenuSection[] = [];
  for (const row of rows) {
    const name = row.section;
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
    : ticketed ? null // see ticket.ticketSales and ticket.extrasSales
    : menu.pricePerGuest != null && menu.pricePerGuest > 0 && guests > 0 ? menu.pricePerGuest * guests : null;
  const fcp = revenue && allComplete && !ticketed ? (totalCost / revenue) * 100 : null;
  const priced = rows.filter((row) => row.fcp != null);
  const ticket = ticketed ? buildTicketPlan(menu, rows) : null;
  const costedIds = [...new Set(costable.map((c) => c.line.recipeId))];
  const costedRecipeIds = costedIds.filter((id) => !id.startsWith(RAW_PREFIX));

  // Every dish on the menu counts, even one without an amount yet: its plate cost and
  // allergen line print either way. Today uses the same rule for this week's dishes.
  const priceGaps = dishGapNames(recipes, lines, now);

  return {
    rows,
    sections,
    totalCost,
    // One ticket costs its costliest combination; prepaid extras pay for themselves.
    costPerGuest: ticket ? ticket.highCost : !aLaCarte && guests > 0 ? totalCost / guests : null,
    revenue,
    fcp,
    overTarget: ticket ? ticket.highFcp != null && ticket.highFcp > menu.targetFcp : fcp != null && fcp > menu.targetFcp,
    costedRecipeIds,
    shoppingList: plan.shoppingList,
    priceGaps,
    issueCount: rows.filter((row) => row.issue).length,
    completeDishes: rows.filter((row) => row.costComplete).length,
    costComplete: allComplete,
    aLaCarte,
    ticket,
    pricedDishes: priced.length,
    averageFcp: priced.length ? priced.reduce((sum, row) => sum + row.fcp!, 0) / priced.length : null,
    overTargetDishes: priced.filter((row) => row.fcp! > menu.targetFcp).length,
  };
}

// The ticket price question: what does one guest cost, and what must a ticket
// sell for? Nothing is guessed: a dish that can't be costed leaves the ticket
// cost blank, since it could be the most expensive one.
function buildTicketPlan(menu: CustomMenuHeader, rows: CustomMenuRow[]): TicketPlan {
  const guests = Math.max(0, menu.guestCount);
  const target = menu.targetFcp > 0 ? menu.targetFcp / 100 : null;
  const price = menu.pricePerGuest != null && menu.pricePerGuest > 0 ? menu.pricePerGuest : null;
  const sum = (values: Array<number | null>) => values.reduce<number | null>((total, value) => (total == null || value == null ? null : total + value), 0);
  const percent = (cost: number | null) => (cost != null && price ? (cost / price) * 100 : null);

  const included = rows.filter((row) => dishRole(row.role) === "INCLUDED")
    .map((row) => ({ row, perTicket: row.issue ? null : row.mode === "fixed" ? row.costPerGuest : row.portionCost }));
  const includedCost = sum(included.map((dish) => dish.perTicket));
  const bySection = new Map<string, CustomMenuRow[]>();
  for (const row of rows) if (dishRole(row.role) === "CHOICE") {
    const name = row.section;
    bySection.set(name, [...(bySection.get(name) ?? []), row]);
  }
  const costOf = (row: CustomMenuRow) => (row.issue ? null : row.portionCost);
  const range = [...bySection].map(([section, dishes]) => {
    const costs = dishes.map(costOf), known = costs.every((cost) => cost != null);
    return { section, dishes, high: known ? Math.max(...(costs as number[])) : null, low: known ? Math.min(...(costs as number[])) : null };
  });
  const groups: TicketGroup[] = range.map(({ section, dishes }) => {
    const rest = sum([includedCost, ...range.filter((other) => other.section !== section).map((other) => other.high)]);
    return {
      section,
      picked: dishes.reduce((total, row) => total + Math.max(0, row.orders ?? 0), 0),
      choices: dishes.map((row) => {
        const ticketCost = sum([rest, costOf(row)]);
        return { row, ticketCost, priceAtTarget: ticketCost != null && target ? ticketCost / target : null, fcp: percent(ticketCost), margin: ticketCost != null && price ? price - ticketCost : null };
      }),
    };
  });

  const ticketDishes = rows.filter((row) => dishRole(row.role) !== "EXTRA");
  const highCost = ticketDishes.length ? sum([includedCost, ...range.map((group) => group.high)]) : null;
  const lowCost = ticketDishes.length ? sum([includedCost, ...range.map((group) => group.low)]) : null;
  const priceAtTarget = highCost != null && highCost > 0 && target ? highCost / target : null;
  const picksMatch = guests > 0 && groups.every((group) => Math.abs(group.picked - guests) < 1e-9);
  const mixCost = picksMatch && highCost != null
    ? sum([includedCost, ...groups.map((group) => group.choices.reduce((total, { row }) => total + (row.portionCost ?? 0) * (row.orders ?? 0), 0) / guests)])
    : null;
  const extras = rows.filter((row) => dishRole(row.role) === "EXTRA");
  const sold = extras.filter((row) => (row.orders ?? 0) > 0);
  return {
    included, includedCost, groups, extras,
    uncosted: [...included.filter((dish) => dish.perTicket == null).map((dish) => dish.row), ...range.flatMap((group) => group.dishes.filter((row) => costOf(row) == null))].map((row) => row.title),
    complete: ticketDishes.length > 0 && highCost != null && ticketDishes.every((row) => row.costComplete),
    highCost, lowCost, priceAtTarget,
    // Whole cents first, so 60.000000001 stays $60 rather than rounding up to $61.
    suggestedPrice: priceAtTarget != null ? Math.ceil(Math.round(priceAtTarget * 100) / 100) : null,
    highFcp: percent(highCost), lowFcp: percent(lowCost),
    picksMatch, mixCost, mixFcp: percent(mixCost),
    ticketSales: price && guests > 0 ? price * guests : null,
    extrasCost: sold.reduce((total, row) => total + (row.cost ?? 0), 0),
    extrasSales: sold.every((row) => row.price != null) ? sold.reduce((total, row) => total + row.price! * row.orders!, 0) : null,
  };
}

// How a menu reads to a guest. A ticketed dinner says what is a choice and
// collects the prepaid extras at the end; other menus print their sections.
export function menuSections(plan: CustomMenuPlan): CustomMenuSection[] {
  if (!plan.ticket) return plan.sections;
  const isExtra = (row: CustomMenuRow) => dishRole(row.role) === "EXTRA";
  const out: CustomMenuSection[] = [];
  for (const section of plan.sections) for (const role of ["INCLUDED", "CHOICE"] as const) {
    const rows = section.rows.filter((row) => dishRole(row.role) === role);
    if (rows.length) out.push({ name: role === "CHOICE" ? `${section.name} · choose one` : section.name, rows });
  }
  const extras = plan.rows.filter(isExtra);
  if (extras.length) out.push({ name: "Prepaid extras", rows: extras });
  return out;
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

/** Past once its Chicago calendar day is over, so tonight's menu stays current through service. Undated is never past. */
export function isPastMenu(menu: { date: Date | null }, now = new Date()) {
  return menu.date != null && !isUpcomingPlan(menu.date, now);
}

/** Upcoming first (soonest at the top), then undated, then past (most recent first). */
export function sortConfirmedMenus<T extends { date: Date | null }>(menus: T[], now = new Date()): T[] {
  const group = (menu: T) => (menu.date == null ? 1 : isPastMenu(menu, now) ? 2 : 0);
  return [...menus].sort((a, b) => {
    const order = group(a) - group(b);
    if (order || !a.date || !b.date) return order;
    return group(a) === 2 ? b.date.getTime() - a.date.getTime() : a.date.getTime() - b.date.getTime();
  });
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
