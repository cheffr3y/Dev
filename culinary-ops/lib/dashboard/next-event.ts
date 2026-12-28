import { eventNumbers } from "../menus/event-numbers";
import type { CustomMenuPlan } from "../menus/custom-menu";
import { mustStartToday, type PrepItem } from "../production/prep-timeline";
import { andList } from "../recipes/recipe-problems";

// Today's headline event: its numbers, where they come from, and what has to happen first.

export type EventSummary = {
  sales: number | null; cost: number | null; margin: number | null; foodCost: number | null;
  target: number | null; // null where nothing sets one
  orders: number | null; guests: number | null; // plates and people are never added together
  costOnly: boolean; // nothing is sold by the plate or the ticket, so there's no margin to show
  bars: { kind: "margin" | "cost"; rows: { id: string; name: string; value: number }[] };
  over: { count: number; target: number; name: string; foodCost: number } | null;
};
type MenuFacts = { guestCount: number; targetFcp: number; pricePerGuest: number | null };
const largestFirst = <T extends { value: number; name: string }>(rows: T[]) => rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

export function menuSummary(menu: MenuFacts, plan: CustomMenuPlan): EventSummary {
  if (plan.aLaCarte) {
    const numbers = eventNumbers(plan.rows.map((row) => ({ orders: row.orders, price: row.price, cost: row.portionCost })));
    const high = plan.rows.filter((row) => row.fcp != null && row.fcp > menu.targetFcp).sort((a, b) => b.fcp! - a.fcp!);
    return { ...numbers, target: menu.targetFcp, guests: null, costOnly: false,
      bars: { kind: "margin", rows: largestFirst(plan.rows.flatMap((row) => row.margin != null && (row.orders ?? 0) > 0 ? [{ id: row.id, name: row.title, value: row.margin * row.orders! }] : [])) },
      over: high.length ? { count: high.length, target: menu.targetFcp, name: high[0].title, foodCost: high[0].fcp! } : null };
  }
  const ticket = plan.ticket;
  const sales = ticket ? (ticket.ticketSales == null || ticket.extrasSales == null ? null : ticket.ticketSales + ticket.extrasSales) : plan.revenue;
  // A ticketed dinner's cost isn't known until every guest's choice is counted.
  const cost = plan.costComplete && (!ticket || ticket.picksMatch) ? plan.totalCost : null;
  const margin = sales != null && cost != null ? sales - cost : null;
  return { sales, cost, margin, foodCost: sales && cost != null ? cost / sales * 100 : null, target: menu.targetFcp, orders: null, guests: menu.guestCount, costOnly: !menu.pricePerGuest,
    bars: { kind: "cost", rows: costRows(plan.rows.map((row) => ({ id: row.id, name: row.title, cost: row.cost }))) }, over: null };
}

/** Banquets carry no price here, so they show what the food costs and nothing about margin. */
export function banquetSummary(guestCount: number, dishes: { id: string; name: string; cost: number | null }[], cost: number | null): EventSummary {
  return { sales: null, cost, margin: null, foodCost: null, target: null, orders: null, guests: guestCount, costOnly: true, bars: { kind: "cost", rows: costRows(dishes) }, over: null };
}

export function festivalSummary(attendance: number, dishes: { id: string; name: string; portions: number; sales: number; cost: number | null }[], cost: number | null): EventSummary {
  const sales = dishes.length && dishes.every((dish) => dish.sales > 0 || dish.portions <= 0) ? dishes.reduce((sum, dish) => sum + dish.sales, 0) || null : null;
  return { sales, cost, margin: sales != null && cost != null ? sales - cost : null, foodCost: sales && cost != null ? cost / sales * 100 : null, target: null,
    orders: Math.round(dishes.reduce((sum, dish) => sum + dish.portions, 0)) || null, guests: attendance, costOnly: false, over: null,
    bars: { kind: "margin", rows: largestFirst(dishes.flatMap((dish) => dish.cost != null && dish.sales > 0 ? [{ id: dish.id, name: dish.name, value: dish.sales - dish.cost }] : [])) } };
}
const costRows = (rows: { id: string; name: string; cost: number | null }[]) => largestFirst(rows.flatMap((row) => row.cost ? [{ id: row.id, name: row.name, value: row.cost }] : []));

/** "The top three dishes bring in 58% of it." Null when the list is too short to say anything. */
export function topShare(bars: EventSummary["bars"]): string | null {
  const total = bars.rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  if (bars.rows.length < 5 || total <= 0) return null;
  const share = Math.round(bars.rows.slice(0, 3).reduce((sum, row) => sum + Math.max(0, row.value), 0) / total * 100);
  return bars.kind === "margin" ? `The top three dishes bring in ${share}% of it.` : `The top three dishes are ${share}% of it.`;
}

export type TodoRow = { key: string; todo: string; why: string; action: string; href: string; danger?: boolean };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What stands between now and service, most serious first. Nothing with a count of zero is listed. */
export function eventBlockers({ href, prepHref, allergens, prep, done, now, over, unchecked, startText }: {
  href: string; prepHref: string;
  allergens: { name: string; needs: string; fix: string }[];
  prep: PrepItem[]; done: Set<string>; now: number; startText: (start: number) => string;
  over: EventSummary["over"]; unchecked: number;
}): TodoRow[] {
  const rows: TodoRow[] = [], starts = mustStartToday(prep, done, now);
  if (allergens.length) {
    const same = new Set(allergens.map((dish) => dish.needs)).size === 1;
    rows.push({ key: "allergens", danger: true, todo: `Fix allergens on ${plural(allergens.length, "dish", "dishes")}`, action: "Fix tags", href: allergens[0].fix,
      why: same ? `${andList(short(allergens.map((dish) => dish.name)))} likely ${allergens.length === 1 ? "needs" : "need"} ${allergens[0].needs}` : short(allergens.map((dish) => `${dish.name} likely needs ${dish.needs}`)).join(". ") });
  }
  for (const item of starts.slice(0, 3)) rows.push({ key: `prep:${item.recipeId}`, todo: `Start ${item.name} ${startText(item.start!)}`, why: `${item.bars.length > 1 ? `${item.bars.length} steps` : item.bars[0].label}${item.usedIn.length ? `, for ${short(item.usedIn).join(", ")}` : ""}`, action: "See prep", href: `${prepHref}&recipe=${item.recipeId}`, danger: item.start! < now });
  if (starts.length > 3) rows.push({ key: "prep:more", todo: `Start ${starts.length - 3} more today`, why: short(starts.slice(3).map((item) => item.name)).join(", "), action: "See prep", href: prepHref });
  if (over) rows.push({ key: "over", todo: `Review ${plural(over.count, "dish", "dishes")} over ${over.target}%`, why: `${over.name} is ${over.count > 1 ? "highest at" : "at"} ${over.foodCost.toFixed(1)}%`, action: "Try prices", href });
  if (unchecked) rows.push({ key: "labels", todo: `Check ${plural(unchecked, "ingredient label")}`, why: "Never checked, and on this menu", action: "Start", href: "/cleanup#allergens" });
  return rows;
}
const short = (names: string[], max = 3) => names.length > max ? [...names.slice(0, max - 1), `${names.length - max + 1} more`] : names;

/** Costing work that isn't tied to one event. */
export function costRowsToClean({ invoices, unpriced, tickets }: {
  invoices: { unmatched: number; lines: number; href: string } | null; unpriced: number;
  tickets: { id: string; name: string; price: number; suggested: number }[];
}): TodoRow[] {
  return [
    ...(invoices?.unmatched ? [{ key: "match", todo: `Match ${plural(invoices.unmatched, "invoice")} to a vendor`, why: invoices.lines ? `${plural(invoices.lines, "line")} ${invoices.lines === 1 ? "isn’t" : "aren’t"} updating your prices` : "Their prices can’t be used until then", action: "Match", href: invoices.href }] : []),
    ...(unpriced ? [{ key: "price", todo: `Price ${plural(unpriced, "ingredient")}`, why: "Recipes using them can’t be costed", action: "Add prices", href: "/cleanup#prices" }] : []),
    ...tickets.map((ticket) => ({ key: `ticket:${ticket.id}`, todo: `Raise the ${ticket.name} ticket`, why: `Priced at $${dollars(ticket.price)}, and $${dollars(ticket.suggested)} is the suggested minimum`, action: "Review", href: `/custom-menus/${ticket.id}` })),
  ];
}
const dollars = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(2);
