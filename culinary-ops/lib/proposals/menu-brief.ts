import { dishRole, menuStyle, type CustomMenuPlan, type CustomMenuRow, type CustomMenuStyle } from "../menus/custom-menu";
import type { ProposalPlan, RevenueLine } from "./proposal";

// What leadership needs from the linked Custom Menu: the dishes, what they cost and what they
// leave. Plain data, so the editor can show it live and the printed brief shows the same.
// Prices are deliberately not applied here: the proposal's own ticket price sets the margins.

export type BriefDish = {
  id: string; title: string; description: string | null;
  cost: number | null; // one portion, or this dish's share of one ticket
  guestCost: number | null; // choices only: the whole ticket for a guest who picks this
  price: number | null; // sold on its own (extras, à la carte)
  sold: number | null;
  complete: boolean;
};
export type BriefSection = { name: string; role: "INCLUDED" | "CHOICE" | "EXTRA" | "PRICED"; dishes: BriefDish[] };
export type MenuBrief = {
  style: CustomMenuStyle; guestCount: number; pricePerGuest: number | null; targetFcp: number;
  lowCost: number | null; suggestedPrice: number | null; sections: BriefSection[];
};
export type MenuExtras = { sales: number; cost: number; complete: boolean };

export function menuBrief(menu: { style?: string | null; guestCount: number; pricePerGuest: number | null; targetFcp: number }, plan: CustomMenuPlan): MenuBrief {
  const style = menuStyle(menu.style);
  const guestCosts = new Map(plan.ticket?.groups.flatMap((g) => g.choices.map((c) => [c.row.id, c.ticketCost] as const)));
  const shares = new Map(plan.ticket?.included.map((d) => [d.row.id, d.perTicket] as const));
  const roleOf = (row: CustomMenuRow): BriefSection["role"] => style === "A_LA_CARTE" ? "PRICED" : style === "TICKETED" ? dishRole(row.role) : "INCLUDED";
  const dish = (row: CustomMenuRow): BriefDish => {
    const role = roleOf(row), priced = role === "PRICED" || role === "EXTRA";
    return {
      id: row.id, title: row.title, description: row.menuDescription,
      cost: role !== "INCLUDED" ? row.portionCost : style === "TICKETED" ? shares.get(row.id) ?? null : row.costPerGuest,
      guestCost: guestCosts.get(row.id) ?? null, price: priced ? row.price : null, sold: priced ? row.orders : null,
      complete: priced || role === "CHOICE" ? row.portionCostComplete : row.costComplete,
    };
  };
  const sections: BriefSection[] = [];
  for (const role of ["PRICED", "INCLUDED", "CHOICE", "EXTRA"] as const) for (const row of plan.rows) {
    if (roleOf(row) !== role) continue;
    const name = role === "EXTRA" ? "Prepaid extras" : row.section.trim() || "Main";
    let section = sections.find((s) => s.role === role && s.name === name);
    if (!section) sections.push((section = { name, role, dishes: [] }));
    section.dishes.push(dish(row));
  }
  // Cost per guest at the target food cost, rounded up to a dollar like a ticketed dinner's own page.
  const perGuest = style === "PER_GUEST" && plan.costPerGuest && menu.targetFcp > 0 ? Math.ceil(Math.round((plan.costPerGuest / menu.targetFcp) * 10_000) / 100) : null;
  return { style, guestCount: menu.guestCount, pricePerGuest: menu.pricePerGuest, targetFcp: menu.targetFcp,
    lowCost: plan.ticket?.lowCost ?? null, suggestedPrice: plan.ticket ? plan.ticket.suggestedPrice : perGuest, sections };
}

// Extras already sold (or forecast) on the menu bring their own sales and food cost. Null until every
// sold extra has a price and a cost, so half of the pair never reaches the totals.
export function menuExtras(plan: CustomMenuPlan): MenuExtras | null {
  const sold = plan.ticket?.extras.filter((row) => (row.orders ?? 0) > 0) ?? [];
  if (!plan.ticket || !sold.length || plan.ticket.extrasSales == null || sold.some((row) => row.cost == null)) return null;
  return { sales: plan.ticket.extrasSales, cost: plan.ticket.extrasCost, complete: sold.every((row) => row.costComplete) };
}

// The proposal's ticket line: the first pre-sold line that moves with guests.
export function ticketLine(plan: ProposalPlan): RevenueLine | null {
  return plan.revenue.find((line) => line.guaranteed && line.scales) ?? null;
}

// One place for guests and ticket price: the ticket line's units follow the headcount unless the
// sponsor gave it a different number of its own.
export function withTicket(plan: ProposalPlan, change: { guests?: number | null; price?: number | null }): ProposalPlan {
  const line = ticketLine(plan);
  const headcount = change.guests !== undefined ? change.guests : plan.headcount;
  const follows = !line || line.units == null || line.units === plan.headcount;
  const next = {
    ...(line ?? { id: "rev-ticket", label: "Ticket", basis: "Pre-sold ticket", units: null, rate: null, guaranteed: true, scales: true }),
    ...(follows ? { units: headcount } : {}),
    ...(change.price !== undefined ? { rate: change.price } : {}),
  };
  return { ...plan, headcount, revenue: line ? plan.revenue.map((r) => (r.id === line.id ? next : r)) : [next, ...plan.revenue] };
}

// Take guests and price from the menu. Blank-only by default, so linking a menu never replaces
// something already typed.
export function applyMenu(plan: ProposalPlan, menu: MenuBrief, overwrite = false): ProposalPlan {
  const line = ticketLine(plan);
  const guests = menu.guestCount > 0 && (overwrite || plan.headcount == null) ? menu.guestCount : undefined;
  const price = menu.pricePerGuest && menu.style !== "A_LA_CARTE" && (overwrite || line?.rate == null) ? menu.pricePerGuest : undefined;
  if (guests === undefined && price === undefined) return plan;
  // Overwriting means the ticket line follows the menu too, even if it had its own units.
  const base = overwrite && line ? { ...plan, revenue: plan.revenue.map((r) => (r.id === line.id ? { ...r, units: plan.headcount } : r)) } : plan;
  return withTicket(base, { guests, price });
}

export function menuDiffers(plan: ProposalPlan, menu: MenuBrief): boolean {
  const price = ticketLine(plan)?.rate ?? null;
  return (menu.guestCount > 0 && plan.headcount != null && plan.headcount !== menu.guestCount)
    || (menu.style !== "A_LA_CARTE" && !!menu.pricePerGuest && price != null && price !== menu.pricePerGuest);
}
