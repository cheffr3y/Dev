// Roadmap 4.9: Today as a work list. A ranked "needs you now" list, so the chef can name the next
// urgent task in seconds, plus what is happening in the next 72 hours. Pure: the loader gathers facts.

import { gapNameList } from "../ingredients/ingredient-scope";

export type PlanKind = "Banquet" | "Event" | "Custom menu" | "Festival";
export type WorkPlan = {
  kind: PlanKind; id: string; name: string; date: Date; href: string;
  guestCount: number | null;   // null where a headcount doesn't apply (festivals, à la carte menus)
  orders?: number | null;      // à la carte menus: expected orders across the menu
  dishes: number | null;       // null for events, which hold no dishes of their own
  linked?: boolean;            // events: linked to a Banquet or Custom Menu
  beoChanges?: { fields: number; paxDelta: number } | null; // banquets: changes since the locked BEO
};
export type WorkInvoices = { needsAttention: number; toReview: number; readyToFinish: number };
export type WorkGaps = { unpriced: string[]; stale: string[]; unreviewed: string[]; reviewStale: string[] };
export type WorkItem = { key: string; level: "now" | "soon" | "review"; title: string; detail: string; href: string };

const DAY = 86400000;
const names = (list: string[]) => gapNameList(list, 3);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayLabel = (date: Date) => date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export function buildWorkList(today: Date, plans: WorkPlan[], invoices: WorkInvoices | null, gaps: WorkGaps) {
  const soonEnd = today.getTime() + 3 * DAY;
  const upcoming = plans.filter(plan => plan.date.getTime() >= today.getTime()).sort((a, b) => a.date.getTime() - b.date.getTime() || a.name.localeCompare(b.name));
  const next72 = upcoming.filter(plan => plan.date.getTime() < soonEnd);
  const items: WorkItem[] = [];

  // Plan problems: within 72 hours they are "now", later this week "soon".
  for (const plan of upcoming) {
    const level = plan.date.getTime() < soonEnd ? "now" as const : "soon" as const, when = dayLabel(plan.date);
    if (plan.beoChanges && plan.beoChanges.fields > 0) {
      const pax = plan.beoChanges.paxDelta ? ` · pax ${plan.beoChanges.paxDelta > 0 ? "+" : ""}${plan.beoChanges.paxDelta}` : "";
      items.push({ key: `beo:${plan.id}`, level, title: `${plan.name}: BEO changed after it was locked`, detail: `${when} · ${plural(plan.beoChanges.fields, "changed field")}${pax}. Reprint the prep sheet.`, href: `${plan.href}/prep-sheet` });
    }
    if (plan.kind === "Event" && !plan.linked) items.push({ key: `link:${plan.id}`, level, title: `${plan.name}: no menu linked`, detail: `${when} · Link the banquet or custom menu that holds its food.`, href: plan.href });
    if (plan.guestCount != null && plan.guestCount <= 0) items.push({ key: `pax:${plan.id}`, level, title: `${plan.name}: guests not entered`, detail: `${when} · ${plan.kind}. Amounts per guest can't be worked out.`, href: plan.href });
    if (plan.orders != null && plan.orders <= 0 && plan.dishes !== 0) items.push({ key: `orders:${plan.id}`, level, title: `${plan.name}: expected orders not entered`, detail: `${when} · ${plan.kind}. Prep and pull-list amounts can't be worked out.`, href: plan.href });
    if (plan.dishes === 0) items.push({ key: `dishes:${plan.id}`, level, title: `${plan.name}: no dishes yet`, detail: `${when} · ${plan.kind} has nothing on its menu.`, href: plan.href });
  }
  if (invoices?.needsAttention) items.push({ key: "invoices:attention", level: "now", title: `${plural(invoices.needsAttention, "invoice")} need${invoices.needsAttention === 1 ? "s" : ""} attention`, detail: "Lines the reader couldn't make sense of. Check them before they skew food spending.", href: "/invoices?state=NEEDS_ATTENTION" });
  if (gaps.unpriced.length) items.push({ key: "prices:missing", level: "soon", title: `${plural(gaps.unpriced.length, "ingredient")} on this week's dishes ${gaps.unpriced.length === 1 ? "has" : "have"} no price`, detail: `${names(gaps.unpriced)}. Costs for those dishes are estimates.`, href: "/cleanup#prices" });
  const review = (invoices?.toReview ?? 0) + (invoices?.readyToFinish ?? 0);
  if (review) items.push({ key: "invoices:review", level: "review", title: `${plural(review, "invoice")} to review`, detail: invoices!.readyToFinish ? `${invoices!.readyToFinish} ready to finish.` : "New or partly reviewed.", href: "/invoices" });
  if (gaps.stale.length) items.push({ key: "prices:stale", level: "review", title: `${plural(gaps.stale.length, "price")} on this week's dishes ${gaps.stale.length === 1 ? "is" : "are"} out of date`, detail: `${names(gaps.stale)}. Last price is over the stale limit.`, href: "/cleanup#prices" });
  const labels = [...gaps.unreviewed, ...gaps.reviewStale]; // one entry per ingredient record; never in both
  if (labels.length) items.push({ key: "labels", level: "review", title: `${plural(labels.length, "allergen label")} on this week's dishes not checked`, detail: `${names(labels)}. Check before allergen lines go out.`, href: "/cleanup#allergens" });

  const order = { now: 0, soon: 1, review: 2 };
  items.sort((a, b) => order[a.level] - order[b.level]); // stable: plan items stay in date order
  return { items, next72 };
}
