import { prisma } from "../db/prisma";
import { buildBanquetPlan } from "../banquets/banquet";
import { dishGapNames, type DishLine } from "../ingredients/ingredient-scope";
import { buildCustomMenuPlan } from "../menus/custom-menu";
import { customMenuLineInclude, customMenuRecipeSelect } from "../menus/custom-menu-data";
import { buildFestivalProposal } from "../menus/festival-proposal";
import { loadEventPrep } from "../production/event-prep-data";
import { loadLikelyMissing, tagsNeeded, type DishRef } from "../recipes/likely-missing-data";
import { banquetSummary, festivalSummary, menuSummary, type EventSummary } from "./next-event";
import type { Plan } from "./plans";

/** The headline event's numbers and everything that could hold it up. Null for an event with no menu linked. */
export async function loadNextEvent(plan: Plan) {
  if (plan.kind === "Event") return null;
  const where = { id: plan.id };
  const [recipes, menu, banquet, festival, prep] = await Promise.all([
    prisma.recipe.findMany({ select: customMenuRecipeSelect }),
    plan.kind === "Custom menu" ? prisma.customMenu.findUnique({ where, include: { items: { include: customMenuLineInclude, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } } }) : null,
    plan.kind === "Banquet" ? prisma.banquet.findUnique({ where, include: { menuItems: { orderBy: { createdAt: "asc" }, include: { recipe: { select: { name: true } } } } } }) : null,
    plan.kind === "Festival" ? prisma.festival.findUnique({ where, include: { menuItems: { orderBy: { sortOrder: "asc" }, include: { recipe: { select: { id: true, name: true, yieldUnit: true } } } } } }) : null,
    loadEventPrep(plan),
  ]);
  let summary: EventSummary, dishes: (DishRef & { id: string; name: string })[], lines: DishLine[];
  if (menu) {
    const built = buildCustomMenuPlan(menu, menu.items, recipes);
    summary = menuSummary(menu, built);
    dishes = built.rows.map((row) => ({ id: row.id, name: row.title, recipeId: row.recipeId, itemId: row.itemId })); lines = menu.items;
  } else if (banquet) {
    const built = buildBanquetPlan(banquet.menuItems.map((line) => ({ recipeId: line.recipeId, recipeName: line.recipe.name, orderedQty: line.orderedQty, unit: line.unit })), recipes);
    summary = banquetSummary(banquet.guestCount, banquet.menuItems.map((line, i) => ({ id: line.id, name: line.recipe.name, cost: built.lineCosts[i].complete ? built.lineCosts[i].cost : null })), banquet.menuItems.length && built.costComplete ? built.totalCost : null);
    dishes = banquet.menuItems.map((line) => ({ id: line.id, name: line.recipe.name, recipeId: line.recipeId })); lines = dishes.map(({ recipeId }) => ({ recipeId: recipeId! }));
  } else if (festival) {
    const built = buildFestivalProposal(festival, festival.menuItems, recipes);
    summary = festivalSummary(festival.expectedAttendance, festival.menuItems.map((line) => { const row = built.forecastById.get(line.id)!;
      return { id: line.id, name: line.name, portions: row.finalPrepPortions, sales: row.projRevenue, cost: built.completeByMenuItemId.get(line.id) ? built.costByMenuItemId.get(line.id)! : null }; }), built.costComplete ? built.plan.totalCost : null);
    dishes = festival.menuItems.map((line) => ({ id: line.id, name: line.name, recipeId: line.recipeId })); lines = dishes.flatMap(({ recipeId }) => recipeId ? [{ recipeId }] : []);
  } else return null; // deleted since the list was read
  const missingFor = await loadLikelyMissing(dishes);
  const allergens = dishes.flatMap((dish) => {
    const missing = missingFor(dish), needs = tagsNeeded(missing);
    // A custom menu fixes its tags in place; elsewhere the ingredient's own page is where the tag lives.
    return needs ? [{ name: dish.name, needs, fix: plan.kind === "Custom menu" ? `${plan.href}?dish=${dish.id}` : `/items/${missing[0].itemId}` }] : [];
  });
  return { summary, allergens, unchecked: dishGapNames(recipes, lines).unreviewed.length, prep: prep.items, done: new Set(prep.done.map((row) => row.recipeId)) };
}

/** Ticketed dinners still to come whose price is under what their food cost calls for. */
export async function loadLowTickets(today: Date) {
  const menus = await prisma.customMenu.findMany({ where: { style: "TICKETED", date: { gte: today }, status: { in: ["DRAFT", "CONFIRMED"] }, pricePerGuest: { gt: 0 } }, include: { items: { include: customMenuLineInclude } }, orderBy: [{ date: "asc" }, { name: "asc" }] });
  if (!menus.length) return [];
  const recipes = await prisma.recipe.findMany({ select: customMenuRecipeSelect });
  return menus.flatMap((menu) => {
    const ticket = buildCustomMenuPlan(menu, menu.items, recipes).ticket;
    return ticket?.complete && ticket.suggestedPrice != null && menu.pricePerGuest! < ticket.suggestedPrice ? [{ id: menu.id, name: menu.name, price: menu.pricePerGuest!, suggested: ticket.suggestedPrice }] : [];
  });
}

/** Invoices with no vendor recorded, and the lines waiting on them. */
export async function loadUnmatchedInvoices() {
  const rows = await prisma.invoiceDocument.findMany({ where: { vendorId: null, reviewState: { notIn: ["DISCARDED", "COMPLETE"] }, purchaseLines: { none: { voided: false } } }, select: { id: true, candidateLineCount: true }, orderBy: { createdAt: "asc" } });
  return { unmatched: rows.length, lines: rows.reduce((sum, row) => sum + row.candidateLineCount, 0), href: rows.length === 1 ? `/invoices?id=${rows[0].id}` : "/invoices" };
}
