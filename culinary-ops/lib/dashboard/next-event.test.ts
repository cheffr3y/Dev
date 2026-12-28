import assert from "node:assert/strict";
import test from "node:test";
import { buildPrepPlan, wallTime } from "../production/prep-timeline";
import { banquetSummary, costRowsToClean, eventBlockers, festivalSummary, topShare } from "./next-event";
import { dayName, daysAway, mergePlans, nextPlan, type PlanFacts } from "./plans";

const day = (text: string) => new Date(`${text}T00:00:00Z`), today = day("2027-03-01");
const plan = (kind: PlanFacts["kind"], id: string, date: string, confirmed = true): PlanFacts => ({ kind, id, name: id, date: day(date), confirmed, serviceClock: null, timeText: null });

test("the headline is the next confirmed plan, however far off", () => {
  const far = mergePlans([plan("Festival", "street-fair", "2027-06-12"), plan("Banquet", "maybe", "2027-03-02", false)], []);
  assert.equal(nextPlan(far)!.key, "festival:street-fair", "a planned date doesn't outrank a confirmed one");
  assert.equal(nextPlan(mergePlans([plan("Banquet", "maybe", "2027-03-02", false)], []))!.id, "maybe", "but something booked is never called nothing"); assert.equal(nextPlan([]), null);
  assert.deepEqual([daysAway(today, today), daysAway(day("2027-03-02"), today), daysAway(day("2027-03-04"), today)], ["is today", "is tomorrow", "is in 3 days"]);
  assert.deepEqual([dayName(today, today), dayName(day("2027-03-04"), today), dayName(day("2027-06-12"), today)], ["today", "Thursday", "June 12"]);
});

test("an event and its linked menu are one plan", () => {
  const event = { id: "e1", name: "Gala", date: day("2027-03-05"), confirmed: true, timeText: null, banquetId: null, customMenuId: "gala-menu" };
  const same = mergePlans([plan("Custom menu", "gala-menu", "2027-03-05", false)], [event]);
  assert.deepEqual(same.map((row) => [row.key, row.confirmed, row.href]), [["custom-menu:gala-menu", true, "/custom-menus/gala-menu"]]);
  assert.deepEqual(mergePlans([plan("Custom menu", "gala-menu", "2027-03-06")], [event]).map((row) => row.key), ["event:e1", "custom-menu:gala-menu"], "a different day stays its own plan");
});

test("sales and margin only where something is sold", () => {
  const banquet = banquetSummary(80, [{ id: "a", name: "Chops", cost: 300 }, { id: "b", name: "Slaw", cost: null }], null);
  assert.deepEqual([banquet.costOnly, banquet.sales, banquet.margin, banquet.cost, banquet.guests, banquet.orders], [true, null, null, null, 80, null]);
  const fair = festivalSummary(1000, [{ id: "a", name: "Tacos", portions: 100, sales: 900, cost: 250 }, { id: "b", name: "Fries", portions: 50, sales: 300, cost: 50 }], 300);
  assert.deepEqual([fair.sales, fair.margin, fair.foodCost, fair.orders, fair.guests], [1200, 900, 25, 150, 1000]); assert.deepEqual(fair.bars.rows.map((row) => [row.name, row.value]), [["Tacos", 650], ["Fries", 250]]);
  assert.equal(topShare(fair.bars), null, "two dishes need no summary");
  assert.equal(topShare({ kind: "margin", rows: [40, 20, 10, 20, 10].map((value, i) => ({ id: `${i}`, name: `${i}`, value })) }), "The top three dishes bring in 70% of it.");
});

test("blockers run allergens, prep, food cost, labels, and zeros disappear", () => {
  const now = wallTime("2027-03-01", "09:00"), service = wallTime("2027-03-03", "17:00");
  const prep = buildPrepPlan([{ id: "l", recipeId: "ham", name: "Ham plate", quantity: 1, unit: "each" }], [{ id: "ham", name: "Cured ham", yieldQty: 1, yieldUnit: "each", prepMinutes: null, cookMinutes: null, components: [], timeSteps: [{ label: "Brine", kind: "WAITING", minutes: 2 * 1440 }] }], service);
  const base = { href: "/custom-menus/x", prepHref: "/production?event=x", now, startText: () => "by 5 pm" };
  const rows = eventBlockers({ ...base, allergens: [{ name: "Tartare", needs: "a tag for eggs", fix: "/f" }, { name: "Frites", needs: "a tag for eggs", fix: "/g" }], prep, done: new Set(), over: { count: 5, target: 25, name: "Shrimp", foodCost: 35.94 }, unchecked: 40 });
  assert.deepEqual(rows.map((row) => [row.todo, row.why, row.action]), [
    ["Fix allergens on 2 dishes", "Tartare and Frites likely need a tag for eggs", "Fix tags"], ["Start Cured ham by 5 pm", "Brine", "See prep"],
    ["Review 5 dishes over 25%", "Shrimp is highest at 35.9%", "Try prices"], ["Check 40 ingredient labels", "Never checked, and on this menu", "Start"]]);
  assert.deepEqual(eventBlockers({ ...base, allergens: [], prep, done: new Set(["ham"]), over: null, unchecked: 0 }), []);
});

test("costs to clean up", () => {
  assert.deepEqual(costRowsToClean({ invoices: { unmatched: 5, lines: 91, href: "/invoices" }, unpriced: 1, tickets: [{ id: "t", name: "Spring Dinner", price: 75, suggested: 80 }] }).map((row) => `${row.todo}. ${row.why}`),
    ["Match 5 invoices to a vendor. 91 lines aren’t updating your prices", "Price 1 ingredient. Recipes using them can’t be costed", "Raise the Spring Dinner ticket. Priced at $75, and $80 is the suggested minimum"]);
  assert.deepEqual(costRowsToClean({ invoices: null, unpriced: 0, tickets: [] }), []);
});
