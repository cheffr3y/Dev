import assert from "node:assert/strict";
import test from "node:test";
import { buildWeekLoad, type LoadBanquet, type LoadEvent, type LoadMenu } from "./week-load";

const day = (n: number) => new Date(Date.UTC(2026, 11, n)), venue = { code: "BREW" };
const dish = (expectedOrders: number | null, totalQty: number | null = null) => ({ role: "INCLUDED", totalQty, expectedOrders });
const menu = (patch: Partial<LoadMenu>): LoadMenu => ({ id: "menu", name: "Menu", date: day(3), guestCount: 0, style: "A_LA_CARTE", venue, items: [dish(40), dish(25.5)], ...patch });
const banquet = (patch: Partial<LoadBanquet> = {}): LoadBanquet => ({ id: "banquet", name: "Banquet", date: day(3), guestCount: 60, venue, ...patch });
const event = (patch: Partial<LoadEvent>): LoadEvent => ({ id: "event", name: "Event", date: day(3), guestCount: 0, venue, banquetId: null, customMenuId: null, customMenu: null, ...patch });
const none = { banquets: [], events: [], menus: [], festivals: [] };

test("an à la carte menu shows expected orders, never adds them to guests and never asks for a headcount", () => {
  const load = buildWeekLoad({ ...none, menus: [menu({})] });
  assert.deepEqual(load.rows.map(row => [row.kind, row.href, row.detail]), [["Custom menu", "/custom-menus/menu", "65.5 expected orders · BREW"]]);
  assert.deepEqual([load.guests, load.missingGuests], [0, 0]);
  assert.equal(buildWeekLoad({ ...none, menus: [menu({ items: [dish(null)] })] }).rows[0].detail, "expected orders not entered · BREW");
});

test("per-guest and ticketed menus count guests and say when they're missing", () => {
  const load = buildWeekLoad({ ...none, menus: [
    menu({ id: "a", name: "A", style: "PER_GUEST", guestCount: 80, items: [dish(null)] }),
    menu({ id: "b", name: "B", style: "TICKETED", guestCount: 0, venue: null, items: [dish(null, 2)] }),
    menu({ id: "c", name: "C", style: "PER_GUEST", guestCount: 0, venue: null, items: [dish(null, 2)] }),
  ] });
  assert.deepEqual(load.rows.map(row => row.detail), ["80 pax · BREW", "pax not entered", ""]);
  assert.deepEqual([load.guests, load.missingGuests], [80, 1], "a menu made of fixed totals needs no headcount");
});

test("an event and its linked plan are one row, and their guests count once", () => {
  const paired = buildWeekLoad({ ...none, banquets: [banquet()], events: [event({ banquetId: "banquet", guestCount: 60 })] });
  assert.deepEqual([paired.rows.map(row => row.kind), paired.guests, paired.missingGuests], [["Event"], 60, 0]);
  const borrowed = buildWeekLoad({ ...none, banquets: [banquet()], events: [event({ banquetId: "banquet" })] });
  assert.deepEqual([borrowed.rows.length, borrowed.guests, borrowed.missingGuests], [1, 60, 0], "an event without a headcount uses its banquet's");
  const orders = buildWeekLoad({ ...none, menus: [menu({})], events: [event({ customMenuId: "menu", customMenu: { style: "A_LA_CARTE" } })] });
  assert.deepEqual([orders.rows.map(row => [row.kind, row.detail]), orders.missingGuests], [[["Event", "65.5 expected orders · BREW"]], 0]);
});

test("links never hide real work: another day, or a second event sharing the menu, still counts", () => {
  const otherDay = buildWeekLoad({ ...none, banquets: [banquet()], events: [event({ banquetId: "banquet", date: day(4), guestCount: 20 })] });
  assert.deepEqual([otherDay.rows.length, otherDay.guests], [2, 80]);
  const shared = { customMenuId: "menu", customMenu: { style: "PER_GUEST" } };
  const twice = buildWeekLoad({ ...none, menus: [menu({ style: "PER_GUEST", guestCount: 50, items: [dish(null)] })], events: [event({ id: "one", ...shared }), event({ id: "two", ...shared, guestCount: 30 })] });
  assert.deepEqual([twice.rows.length, twice.guests], [2, 80]);
});
