import { isoDate } from "../banquets/banquet-week";

// Everything on the calendar from today on, as one list: banquets, custom menus, festivals and events.

export type PlanKind = "Banquet" | "Event" | "Custom menu" | "Festival";
export type PlanFacts = {
  kind: PlanKind; id: string; name: string; date: Date; confirmed: boolean;
  serviceClock: string | null; // "17:00", set by a person
  timeText: string | null; // what was typed about the time
};
export type Plan = PlanFacts & { key: string; href: string };
export type EventFacts = Omit<PlanFacts, "kind" | "serviceClock"> & { banquetId: string | null; customMenuId: string | null };

const PATHS: Record<PlanKind, [key: string, path: string]> = { Banquet: ["banquet", "banquets"], Event: ["event", "events"], "Custom menu": ["custom-menu", "custom-menus"], Festival: ["festival", "festivals"] };

/** The same key production planning uses for a source, e.g. "custom-menu:<id>". */
export const planKey = (kind: PlanKind, id: string) => `${PATHS[kind][0]}:${id}`;

/** An event on the same day as its linked banquet or menu is that plan, and confirming either confirms it. */
export function mergePlans(plans: PlanFacts[], events: EventFacts[]): Plan[] {
  const merged = plans.map((plan) => ({ ...plan }));
  const alone = events.filter((event) => {
    const linked = merged.find((plan) => isoDate(plan.date) === isoDate(event.date) && ((plan.kind === "Banquet" && plan.id === event.banquetId) || (plan.kind === "Custom menu" && plan.id === event.customMenuId)));
    if (linked) { linked.confirmed ||= event.confirmed; linked.timeText ??= event.timeText; }
    return !linked;
  });
  return [...merged, ...alone.map(({ id, name, date, confirmed, timeText }) => ({ kind: "Event" as const, id, name, date, confirmed, timeText, serviceClock: null }))]
    .map((plan) => ({ ...plan, key: planKey(plan.kind, plan.id), href: `/${PATHS[plan.kind][1]}/${plan.id}` }))
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.name.localeCompare(b.name));
}

/** The next confirmed plan, however far off. Only when nothing is confirmed, the next one of any kind. */
export const nextPlan = (plans: Plan[]) => plans.find((plan) => plan.confirmed) ?? plans[0] ?? null;

/** "is today", "is tomorrow", "is in 3 days" */
export function daysAway(date: Date, today: Date) {
  const days = Math.round((date.getTime() - today.getTime()) / 86400000);
  return days <= 0 ? "is today" : days === 1 ? "is tomorrow" : `is in ${days} days`;
}

/** What to call the day in a heading: "today", "Thursday" this week, else "January 30". */
export function dayName(date: Date, today: Date) {
  const days = Math.round((date.getTime() - today.getTime()) / 86400000);
  return days <= 0 ? "today" : date.toLocaleDateString("en-US", days < 7 ? { weekday: "long", timeZone: "UTC" } : { month: "long", day: "numeric", timeZone: "UTC" });
}
