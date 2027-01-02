import assert from "node:assert/strict";
import test from "node:test";
import { applyResults, difference, marginGaps, readRecap, recapNumbers, recapReady, recapSummary, relockDishes, soldPoints, type ExtraInput, type RecapDish } from "./custom-menu-recap";

const dish = (id: string, data: Partial<RecapDish> = {}): RecapDish => ({ id, title: id, section: "Mains", expected: 10, price: 50, cost: 10, sold: null, sales: null, ...data });
const input = (dishes: Record<string, { sold: string; sales: string }>, guests = "") => ({ guests, notes: " Busy night ", dishes, extras: [] as ExtraInput[] });

test("totals compare results with the projection", () => {
  const n = recapNumbers([dish("Steak", { sold: 12 }), dish("Soup", { expected: 20, price: 10, cost: 2, sold: 15, sales: 140 })]);
  assert.deepEqual(n.projected, { orders: 30, sales: 700, cost: 140, margin: 560, foodCost: 20 });
  // 12 × $50, plus the reported $140 rather than 15 × $10.
  assert.deepEqual([n.actual.orders, n.actual.sales, n.actual.cost, n.actual.margin], [27, 740, 150, 590]);
});

test("a dish with no count holds the totals back; zero does not", () => {
  const n = recapNumbers([dish("Steak", { sold: 12 }), dish("Soup")]);
  assert.equal(n.actual.sales, null); assert.equal(n.actual.orders, null); assert.deepEqual(n.waiting, ["Soup"]);
  assert.equal(recapNumbers([dish("Steak", { sold: 12 }), dish("Soup", { sold: 0, price: null, cost: null })]).actual.sales, 600);
});

test("no price or an incomplete cost is named, never guessed; comped plates still cost", () => {
  const n = recapNumbers([dish("Steak", { sold: 2, price: null }), dish("Soup", { sold: 3, cost: null })]);
  assert.deepEqual([n.unpriced, n.uncosted, n.actual.sales, n.actual.cost], [["Steak"], ["Soup"], null, null]);
  assert.deepEqual(recapNumbers([dish("Steak", { sold: 2, sales: 0 })]).rows[0].actual, { orders: 2, sales: 0, cost: 20, margin: -20, foodCost: null });
});

test("typed results are checked before they're stored", () => {
  const ok = applyResults([dish("a"), dish("b", { sold: 4 })], input({ a: { sold: "1,200", sales: "$5,000.50" } }, "90"));
  assert.ok(ok.ok); assert.deepEqual([ok.dishes[0].sold, ok.dishes[0].sales, ok.dishes[1].sold, ok.guests, ok.notes], [1200, 5000.5, 4, 90, "Busy night"]);
  assert.equal(applyResults([dish("a")], input({ a: { sold: "-1", sales: "" } })).ok, false);
  assert.equal(applyResults([dish("a")], input({ a: { sold: "ten", sales: "" } })).ok, false);
  assert.equal(applyResults([dish("a")], input({ a: { sold: "", sales: "40" } })).ok, false);
  assert.equal(applyResults([dish("a")], input({}, "4.5")).ok, false);
});

test("relocking takes new costs, keeps counts, and keeps a sold dish that left the menu", () => {
  const out = relockDishes([dish("a", { sold: 3 }), dish("gone", { sold: 2 }), dish("unsold", { sold: 0 })], [dish("a", { cost: 12 }), dish("new")]);
  assert.deepEqual(out.map((d) => [d.id, d.cost, d.sold]), [["a", 12, 3], ["new", 10, null], ["gone", 10, 2]]);
});

test("differences carry their sign, and a rounded nothing is zero", () => {
  assert.equal(difference(12, 10, "count"), "+2"); assert.equal(difference(90, 100, "money"), "−$10");
  assert.equal(difference(100.2, 100, "money"), "$0"); assert.equal(difference(24, 25.7, "points"), "−1.7 pts"); assert.equal(difference(null, 1, "count"), null);
});

test("the summary states results and waits for the counts", () => {
  const dishes = [dish("Steak", { sold: 14 }), dish("Soup", { sold: 5 })];
  assert.deepEqual(recapSummary({ dishes, targetFcp: 25, guests: 10 }), [
    "Sales were $950, $50 (5.0%) under projection.", "10 guests, $95.00 a guest in food sales.", "Food cost was 20.0%, 5.0 points under the 25% target.",
    "Steak sold the most: 14, against 10 projected.", "Steak beat its projected margin by the most: $160.", "Soup fell furthest short: $200 under its projected margin.",
  ]);
  assert.deepEqual(recapSummary({ dishes: [dish("Steak", { sold: 14 }), dish("Soup")], targetFcp: 25, guests: null }), []);
});

test("results open on the day, for à la carte menus", () => {
  const now = new Date("2027-01-01T03:00:00Z"); // still New Year's Eve in Chicago
  const menu = { style: "A_LA_CARTE", status: "CONFIRMED", date: new Date("2026-12-31T00:00:00Z") };
  assert.equal(recapReady(menu, now), true); assert.equal(recapReady({ ...menu, date: new Date("2027-01-01T00:00:00Z") }, now), false);
  assert.equal(recapReady({ ...menu, style: "TICKETED" }, now), false); assert.equal(recapReady({ ...menu, date: null }, now), false); assert.equal(recapReady({ ...menu, date: null, status: "COMPLETE" }, now), true);
  assert.equal(readRecap(null), null); assert.equal(readRecap({ version: 9 }), null);
});

const extra = (title: string, data: Partial<ExtraInput> = {}): ExtraInput => ({ title, price: "8", cost: "2", sold: "5", sales: "", ...data });
const withExtras = (extras: ExtraInput[], dishes = [dish("Steak", { sold: 10 })]) => applyResults(dishes, { ...input({}), extras });

test("added items count toward results but never the projection", () => {
  const out = withExtras([extra("Fries"), extra("", { price: "", cost: "", sold: " " })]); assert.ok(out.ok);
  assert.deepEqual(out.dishes.map((d) => [d.title, d.extra]), [["Steak", undefined], ["Fries", true]]);
  const n = recapNumbers(out.dishes);
  assert.deepEqual([n.projected.orders, n.projected.sales], [10, 500]); assert.deepEqual([n.actual.orders, n.actual.sales, n.actual.cost, n.actual.margin], [15, 540, 110, 430]);
  // Saving again replaces the list, so a removed row is gone; relocking keeps it.
  const again = applyResults(out.dishes, input({})); assert.ok(again.ok); assert.deepEqual(again.dishes.map((d) => d.title), ["Steak"]);
  assert.deepEqual(relockDishes(out.dishes, [dish("Steak")]).map((d) => d.title), ["Steak", "Fries"]);
});

test("an added item with no cost counts in sales only, and is named", () => {
  const out = withExtras([extra("Flatbread", { cost: "" })]); assert.ok(out.ok);
  const n = recapNumbers(out.dishes);
  assert.deepEqual([n.actual.sales, n.actual.margin, n.actual.foodCost, n.uncosted, n.leftOut.map((d) => d.title)], [540, 400, 20, [], ["Flatbread"]]);
  const said = recapSummary({ dishes: out.dishes, targetFcp: 25, guests: null }).join(" ");
  assert.match(said, /Items added that night brought in \$40: Flatbread \(5\)\./); assert.match(said, /leave out Flatbread \(\$40 in sales\), which has no plate cost/);
});

test("a started added item needs a name, a count and a price or sales", () => {
  for (const line of [extra(" "), extra("Fries", { sold: "" }), extra("Fries", { price: "" }), extra("Fries", { cost: "x" })]) assert.equal(withExtras([line]).ok, false);
  assert.equal(withExtras([extra("Fries", { price: "", sales: "36" })]).ok, true);
});

test("the charts plot what sold, and the margin bars add up to the headline difference", () => {
  const n = recapNumbers([dish("Steak", { sold: 12 }), dish("Soup", { sold: 5, sales: 200 }), dish("Cake", { sold: 0 }), dish("Fries", { expected: null, sold: 4, cost: null, extra: true })]);
  const { points, averageSold, averageMargin } = soldPoints(n.rows, 22);
  assert.deepEqual(points.map((p) => [p.title, p.sold, p.margin, p.over]), [["Steak", 12, 40, false], ["Soup", 5, 30, true]]);
  assert.equal(averageSold, 8.5); assert.equal(averageMargin, 630 / 17);
  const gaps = marginGaps(n.rows); assert.deepEqual(gaps.bars.map((b) => [b.title, b.gap]), [["Steak", 80], ["Soup", -250], ["Cake", -400]]);
  assert.equal(gaps.total, n.actual.margin! - n.projected.margin!);
  const short = marginGaps(n.rows, 2); assert.deepEqual(short.bars.map((b) => [b.title, b.gap]), [["Cake", -400], ["2 smaller dishes", -170]]);
});
