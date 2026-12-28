import assert from "node:assert/strict";
import test from "node:test";
import type { CustomMenuLine, CustomMenuRecipe } from "../menus/custom-menu";
import { buildCustomMenuWatchlist, type WatchedCustomMenu } from "./custom-menu-watchlist";

const now = new Date("2026-12-28T12:00:00Z"), date = new Date("2027-01-05T00:00:00Z");
const recipe = (id: string, unitCost: number, menuPrice: number | null = null): CustomMenuRecipe => ({
  id, name: id, yieldQty: 1, yieldUnit: "each", menuPrice, byproductUses: undefined, components: [],
  items: [{ quantity: 1, unit: "each", item: { id: `${id}-item`, name: id, category: "Meat", unit: "each", unitCost, priceUpdatedAt: now } }],
});
const line = (id: string, recipeId: string, overrides: Partial<CustomMenuLine> = {}): CustomMenuLine => ({
  id, recipeId, section: "Mains", menuTitle: null, menuDescription: null, portionQty: 1, portionUnit: "each", totalQty: null, totalUnit: null, sortOrder: 0, ...overrides,
});
const menu = (id: string, style: string, items: CustomMenuLine[], pricePerGuest: number | null = null): WatchedCustomMenu =>
  ({ id, name: id, date, style, guestCount: 10, pricePerGuest, targetFcp: 30, items });

test("à la carte dishes are flagged one by one, worst first", () => {
  const list = buildCustomMenuWatchlist([menu("Pop-up", "A_LA_CARTE", [
    line("ok", "Cheap", { menuPrice: 20 }), line("high", "Steak", { menuPrice: 20 }), line("worst", "Steak", { menuPrice: 12, menuTitle: "Bavette" }),
  ])], [recipe("Cheap", 2), recipe("Steak", 10)], now);
  assert.deepEqual(list.rows.map(row => [row.title, Math.round(row.fcp), row.menuId]), [["Bavette", 83, "Pop-up"], ["Steak", 50, "Pop-up"]]);
  assert.equal(list.needsReview, 0);
});

test("a dish with no price or no ingredient cost is counted for review, never flagged", () => {
  const list = buildCustomMenuWatchlist([menu("Pop-up", "A_LA_CARTE", [line("unpriced", "Steak"), line("uncosted", "Mystery", { menuPrice: 5 })])], [recipe("Steak", 10), recipe("Mystery", 0)], now);
  assert.deepEqual([list.rows.length, list.needsReview], [0, 2]);
});

test("per-guest and ticketed menus are judged on the price guests pay", () => {
  const recipes = [recipe("Steak", 10, 12)];
  const list = buildCustomMenuWatchlist([
    menu("Fair", "PER_GUEST", [line("a", "Steak")], 50), menu("Tight", "PER_GUEST", [line("b", "Steak")], 20), menu("Supper club", "TICKETED", [line("c", "Steak", { role: "INCLUDED" })], 25),
  ], recipes, now);
  assert.deepEqual(list.rows.map(row => [row.menuName, row.title, Math.round(row.fcp)]), [["Tight", "Whole menu, per guest", 50], ["Supper club", "Whole ticket", 40]]);
});

test("no upcoming menus is an empty list, not an error", () => assert.deepEqual(buildCustomMenuWatchlist([], [], now), { menus: 0, rows: [], needsReview: 0 }));
