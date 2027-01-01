// What an à la carte event really sold, against what was projected.
//
// The first save locks the projection (expected orders, price, plate cost) inside the recap, because
// the menu page always costs at today's ingredient prices: without a lock, next month's invoices
// would quietly rewrite last month's result. Nothing is guessed: a dish with no count, price or full
// cost leaves the totals that need it blank.
import { z } from "zod";
import { businessDate, chicagoToday } from "../prep/prep-dates";
import type { CustomMenuPlan } from "./custom-menu";
import { eventNumbers } from "./event-numbers";

const amount = z.number().finite().min(0).max(10_000_000).nullable();
const dishSchema = z.object({
  id: z.string(), title: z.string(), section: z.string(),
  expected: amount, price: amount,
  cost: amount, // one plate; null unless it was fully costed
  sold: amount, // null = not entered, which is not the same as 0
  sales: amount, // net sales as reported; null = sold × price
});
const recapSchema = z.object({
  version: z.literal(1), lockedAt: z.string(), savedAt: z.string(), savedBy: z.string().nullable(),
  targetFcp: z.number(), guests: amount, notes: z.string(), dishes: z.array(dishSchema),
});
export type RecapDish = z.infer<typeof dishSchema>;
export type EventRecap = z.infer<typeof recapSchema>;

export function readRecap(value: unknown): EventRecap | null {
  const parsed = recapSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Results can go in from the day of the event, or once an undated menu is marked complete. */
export function recapReady(menu: { style: string; status: string; date: Date | null }, now = new Date()): boolean {
  if (menu.style !== "A_LA_CARTE") return false;
  return menu.status === "COMPLETE" || (menu.date != null && menu.date <= businessDate(chicagoToday(now)));
}

/** The projection as the menu stands now, with no results yet. */
export function projectedDishes(plan: Pick<CustomMenuPlan, "rows">): RecapDish[] {
  return plan.rows.map((row) => ({
    id: row.id, title: row.title, section: row.section, expected: row.orders, price: row.price,
    cost: row.portionCostComplete ? row.portionCost : null, sold: null, sales: null,
  }));
}

/** Relock on today's menu. Counts stay, and so does a dish that sold but has since left the menu. */
export function relockDishes(locked: RecapDish[], fresh: RecapDish[]): RecapDish[] {
  const before = new Map(locked.map((dish) => [dish.id, dish]));
  const now = new Set(fresh.map((dish) => dish.id));
  return [
    ...fresh.map((dish) => ({ ...dish, sold: before.get(dish.id)?.sold ?? null, sales: before.get(dish.id)?.sales ?? null })),
    ...locked.filter((dish) => !now.has(dish.id) && (dish.sold ?? 0) > 0),
  ];
}

const typed = (label: string, whole = false) => z.string().trim().max(20).transform((text, context) => {
  if (!text) return null;
  const value = Number(text.replace(/[$,]/g, ""));
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000 || (whole && !Number.isInteger(value))) {
    context.addIssue({ code: "custom", message: `${label} needs a ${whole ? "whole " : ""}number, zero or more.` });
    return z.NEVER;
  }
  return value;
});

export type RecapInput = { guests: string; notes: string; dishes: Record<string, { sold: string; sales: string }> };

/** Checks what was typed and puts it on the locked dishes. Dishes left out keep what they had. */
export function applyResults(dishes: RecapDish[], input: RecapInput): { ok: true; guests: number | null; notes: string; dishes: RecapDish[] } | { ok: false; error: string } {
  const guests = typed("Guests served", true).safeParse(input.guests);
  if (!guests.success) return { ok: false, error: guests.error.issues[0].message };
  const out: RecapDish[] = [];
  for (const dish of dishes) {
    const line = input.dishes[dish.id];
    if (!line) { out.push(dish); continue; }
    const sold = typed(`${dish.title}: sold`).safeParse(line.sold), sales = typed(`${dish.title}: net sales`).safeParse(line.sales);
    if (!sold.success) return { ok: false, error: sold.error.issues[0].message };
    if (!sales.success) return { ok: false, error: sales.error.issues[0].message };
    if (sales.data && !sold.data) return { ok: false, error: `${dish.title} has sales but no plates sold. Enter how many sold.` };
    out.push({ ...dish, sold: sold.data, sales: sales.data });
  }
  return { ok: true, guests: guests.data, notes: input.notes.trim(), dishes: out };
}

export type RecapTotals = { orders: number | null; sales: number | null; cost: number | null; margin: number | null; foodCost: number | null };
export type RecapRow = RecapDish & { projected: RecapTotals; actual: RecapTotals };

const totals = (orders: number | null, sales: number | null, cost: number | null): RecapTotals => ({
  orders, sales, cost, margin: sales != null && cost != null ? sales - cost : null, foodCost: sales && cost != null ? cost / sales * 100 : null,
});
const sum = (values: Array<number | null>) => values.reduce<number | null>((total, value) => (total == null || value == null ? null : total + value), 0);
/** Price or cost for a count: none sold is $0, even for a dish with no price. */
const times = (count: number | null, each: number | null) => (count == null ? null : count === 0 ? 0 : each == null ? null : count * each);

export function recapNumbers(dishes: RecapDish[]) {
  const rows: RecapRow[] = dishes.map((dish) => ({
    ...dish,
    projected: totals(dish.expected ?? 0, times(dish.expected ?? 0, dish.price), times(dish.expected ?? 0, dish.cost)),
    actual: totals(dish.sold, dish.sold == null ? null : dish.sales ?? times(dish.sold, dish.price), times(dish.sold, dish.cost)),
  }));
  // The same sums as the menu page, so the projection here is the one the chef saw there.
  const plan = eventNumbers(dishes.map((dish) => ({ orders: dish.expected, price: dish.price, cost: dish.cost })));
  return {
    rows,
    projected: { orders: plan.orders, sales: plan.sales, cost: plan.cost, margin: plan.margin, foodCost: plan.foodCost } as RecapTotals,
    actual: totals(sum(rows.map((row) => row.actual.orders)), sum(rows.map((row) => row.actual.sales)), sum(rows.map((row) => row.actual.cost))),
    waiting: rows.filter((row) => row.sold == null).map((row) => row.title),
    unpriced: rows.filter((row) => (row.sold ?? 0) > 0 && row.actual.sales == null).map((row) => row.title),
    uncosted: rows.filter((row) => ((row.sold ?? 0) > 0 || (row.expected ?? 0) > 0) && row.cost == null).map((row) => row.title),
  };
}

const dollars = (value: number) => Math.abs(value).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const wholeDollars = (value: number | null) => (value == null ? "Not yet" : `${Math.round(value) < 0 ? "−" : ""}${dollars(value)}`);
const plates = (value: number) => Number(value.toFixed(2)).toLocaleString("en-US");

/** "+$310", "−4", "0": the sign is written out, so it reads without color. */
export function difference(actual: number | null, projected: number | null, kind: "money" | "count" | "points"): string | null {
  if (actual == null || projected == null) return null;
  const gap = actual - projected;
  const shown = kind === "money" ? dollars(gap) : kind === "points" ? `${Math.abs(gap).toFixed(1)} pts` : plates(Math.abs(gap));
  const none = kind === "money" ? "$0" : kind === "points" ? "0.0 pts" : "0";
  return shown === none ? none : `${gap > 0 ? "+" : "−"}${shown}`;
}

/** The result in a few plain sentences. Only facts the numbers hold: no reasons, which are the chef's to add. */
export function recapSummary(recap: Pick<EventRecap, "dishes" | "targetFcp" | "guests">): string[] {
  const { rows, projected, actual } = recapNumbers(recap.dishes);
  const lines: string[] = [];
  if (actual.sales != null) {
    const gap = projected.sales == null ? null : actual.sales - projected.sales;
    lines.push(gap == null ? `Sales were ${wholeDollars(actual.sales)}.`
      : dollars(gap) === "$0" ? `Sales were ${wholeDollars(actual.sales)}, right on projection.`
      : `Sales were ${wholeDollars(actual.sales)}, ${dollars(gap)} (${Math.abs(gap / projected.sales! * 100).toFixed(1)}%) ${gap > 0 ? "over" : "under"} projection.`);
    if (recap.guests) lines.push(`${plates(recap.guests)} guests, ${(actual.sales / recap.guests).toLocaleString("en-US", { style: "currency", currency: "USD" })} a guest in food sales.`);
  }
  if (actual.foodCost != null) {
    const gap = Number((actual.foodCost - recap.targetFcp).toFixed(1));
    lines.push(`Food cost was ${actual.foodCost.toFixed(1)}%, ${gap === 0 ? "on" : `${Math.abs(gap).toFixed(1)} points ${gap > 0 ? "over" : "under"}`} the ${Number(recap.targetFcp.toFixed(1))}% target.`);
  }
  if (rows.length < 2 || rows.some((row) => row.sold == null)) return lines;
  const top = Math.max(...rows.map((row) => row.sold!)), best = rows.filter((row) => row.sold === top);
  if (top > 0 && best.length === 1) lines.push(`${best[0].title} sold the most: ${plates(top)}, against ${plates(best[0].expected ?? 0)} projected.`);
  const moved = rows.filter((row) => row.actual.margin != null && row.projected.margin != null)
    .map((row) => ({ title: row.title, gap: row.actual.margin! - row.projected.margin! })).sort((a, b) => b.gap - a.gap);
  const up = moved[0], down = moved.at(-1);
  if (up && Math.round(up.gap) > 0) lines.push(`${up.title} beat its projected margin by the most: ${dollars(up.gap)}.`);
  if (down && Math.round(down.gap) < 0) lines.push(`${down.title} fell furthest short: ${dollars(down.gap)} under its projected margin.`);
  return lines;
}
