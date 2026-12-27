import { expectedOrdersTotal, menuStyle, needsGuestCount } from "../menus/custom-menu";
import { guestLabel } from "../banquets/guest-count";
import { isoDate } from "../banquets/banquet-week";

// "This week's event & banquet load" on Today. An Event is a calendar entry for food held in a linked
// Banquet or Custom Menu, so a linked pair on the same day is one row and its guests count once.

type Dated = { id: string; name: string; date: Date };
export type LoadBanquet = Dated & { guestCount: number; venue: { code: string } };
export type LoadEvent = LoadBanquet & { banquetId: string | null; customMenuId: string | null; customMenu: { style: string } | null };
export type LoadMenu = Dated & { guestCount: number; style: string; venue: { code: string } | null; items: Array<{ role: string | null; totalQty: number | null; expectedOrders: number | null }> };
export type LoadFestival = Dated & { expectedAttendance: number };
export type LoadRow = Dated & { kind: "Banquet" | "Event" | "Custom menu" | "Festival"; href: string; detail: string };

export function buildWeekLoad({ banquets, events, menus, festivals }: { banquets: LoadBanquet[]; events: LoadEvent[]; menus: LoadMenu[]; festivals: LoadFestival[] }) {
  let guests = 0, missingGuests = 0;
  const rows: LoadRow[] = [];
  // guestCount null: a headcount doesn't apply, so none is asked for. Orders are plates, never guests.
  const add = (row: Dated & { kind: LoadRow["kind"]; href: string }, guestCount: number | null, orders: number | null, code?: string) => {
    guests += Math.max(0, guestCount ?? 0);
    if (guestCount != null && guestCount <= 0) missingGuests++;
    const detail = [guestCount != null && guestLabel(guestCount, "pax"),
      orders != null && (orders > 0 ? `${orders.toLocaleString("en-US")} expected orders` : "expected orders not entered"), code].filter(Boolean).join(" · ");
    rows.push({ id: row.id, name: row.name, date: row.date, kind: row.kind, href: row.href, detail });
  };

  const shown = new Set<string>(); // banquets and menus already covered by their event
  const linkedPlan = <T extends Dated>(plans: T[], id: string | null, date: Date) => plans.find(plan => plan.id === id && isoDate(plan.date) === isoDate(date));
  for (const event of events) {
    const banquet = linkedPlan(banquets, event.banquetId, event.date), menu = linkedPlan(menus, event.customMenuId, event.date);
    // An event without its own headcount borrows its plan's, once: two events can share a menu.
    const plan = banquet ?? menu;
    const borrowed = plan && !shown.has(plan.id) ? plan.guestCount : 0;
    const count = event.guestCount > 0 ? event.guestCount : borrowed;
    const byOrders = !banquet && !!event.customMenu && menuStyle(event.customMenu.style) === "A_LA_CARTE";
    add({ ...event, kind: "Event", href: `/events/${event.id}` }, byOrders && count <= 0 ? null : count,
      menu && byOrders ? expectedOrdersTotal(menu.items) : null, event.venue.code);
    if (banquet) shown.add(banquet.id);
    if (menu) shown.add(menu.id);
  }
  for (const banquet of banquets) if (!shown.has(banquet.id)) add({ ...banquet, kind: "Banquet", href: `/banquets/${banquet.id}` }, banquet.guestCount, null, banquet.venue.code);
  for (const menu of menus) if (!shown.has(menu.id)) add({ ...menu, kind: "Custom menu", href: `/custom-menus/${menu.id}` },
    needsGuestCount(menu) || (menuStyle(menu.style) !== "A_LA_CARTE" && menu.guestCount > 0) ? menu.guestCount : null,
    menuStyle(menu.style) === "A_LA_CARTE" ? expectedOrdersTotal(menu.items) : null, menu.venue?.code);
  for (const festival of festivals) rows.push({ id: festival.id, name: festival.name, date: festival.date, kind: "Festival", href: `/festivals/${festival.id}`, detail: `${festival.expectedAttendance} expected attendees` });

  rows.sort((a, b) => a.date.getTime() - b.date.getTime() || a.name.localeCompare(b.name));
  return { rows, guests, missingGuests };
}
