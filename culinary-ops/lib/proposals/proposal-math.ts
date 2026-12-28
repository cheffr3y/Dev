import { ticketLine, type MenuBrief, type MenuExtras } from "./menu-brief";
import type { ExpenseLine, ProposalPlan, RevenueLine, StaffLine } from "./proposal";

// The decision-pack numbers (sections 1, 4, 5, 7, 10–12). Pure, so the editor shows the same
// figures live that the printed packet shows.
//
// How a line moves with attendance ("scenario factor" f = paid guests ÷ target headcount):
//   • revenue lines marked "scales" multiply their units by f; others (sponsorships) stay put
//   • per-guest expenses and linked-menu food cost multiply by paid guests
//   • % of revenue expenses (card / ticketing fees) follow gross revenue
//   • fixed expenses and staffing labor stay put (the crew is booked either way)

export type MenuFood = { costPerGuest: number | null; complete: boolean; name: string; extras?: MenuExtras | null; brief?: MenuBrief };

const v = (n: number | null | undefined) => (n != null && Number.isFinite(n) ? n : 0);

export function revenueTotal(line: RevenueLine, factor = 1) {
  return v(line.units) * (line.scales ? factor : 1) * v(line.rate);
}

export function staffCost(line: StaffLine, fringePct: number | null) {
  if (line.rate == null) return 0; // salaried: not costed to the event
  return v(line.hours) * line.rate * (1 + v(fringePct) / 100);
}

export type CostRow = { key: string; label: string; basis: string; amount: number; kind: ExpenseLine["kind"] | "menu" | "labor"; pending?: boolean };

export function buildProposalNumbers(plan: ProposalPlan, menu: MenuFood | null, factor = 1) {
  const headcount = v(plan.headcount);
  const guests = headcount * factor;

  // Prepaid extras counted on the linked menu bring both their sales and their food cost.
  const extras = plan.useMenuFoodCost ? menu?.extras ?? null : null;
  const lines: RevenueLine[] = extras ? [...plan.revenue, { id: "menu-extras", label: "Prepaid extras", basis: `From ${menu!.name}`, units: 1, rate: extras.sales, guaranteed: true, scales: true }] : plan.revenue;
  const revenueRows = lines.map(line => ({ line, total: revenueTotal(line, factor) }));
  const guaranteed = revenueRows.filter(r => r.line.guaranteed).reduce((s, r) => s + r.total, 0);
  const speculative = revenueRows.filter(r => !r.line.guaranteed).reduce((s, r) => s + r.total, 0);
  const gross = guaranteed + speculative;

  const costRows: CostRow[] = [];
  const menuFoodUsed = plan.useMenuFoodCost && menu != null && menu.costPerGuest != null;
  if (menuFoodUsed) {
    costRows.push({ key: "menu", label: `Food cost (${menu!.name})`, basis: `${fmtGuests(guests)} guests × ${fmtMoney(menu!.costPerGuest!)} per guest${menu!.complete ? "" : " (estimate)"}`, amount: guests * menu!.costPerGuest!, kind: "menu" });
  }
  if (extras) costRows.push({ key: "menu-extras", label: "Food cost of prepaid extras", basis: `From ${menu!.name}${extras.complete ? "" : " (estimate)"}`, amount: extras.cost * factor, kind: "menu" });
  for (const e of plan.expenses) {
    const amount = e.kind === "fixed" ? v(e.amount) : e.kind === "per-guest" ? v(e.amount) * guests : (v(e.amount) / 100) * gross;
    costRows.push({ key: e.id, label: e.label || "Expense", basis: e.basis, amount, kind: e.kind, pending: e.amount == null });
  }
  const labor = plan.staff.reduce((s, line) => s + staffCost(line, plan.fringePct), 0);
  if (labor > 0) {
    const hours = plan.staff.filter(l => l.rate != null).reduce((s, l) => s + v(l.hours), 0);
    costRows.push({ key: "labor", label: "Loaded labor (from staffing)", basis: `${fmtGuests(hours)} costed hrs${plan.fringePct ? ` + ${plan.fringePct}% fringe` : ""}`, amount: labor, kind: "labor" });
  }
  const totalCost = costRows.reduce((s, r) => s + r.amount, 0);
  const net = gross - totalCost;
  const margin = gross > 0 ? (net / gross) * 100 : null;

  return {
    headcount, guests, revenueRows, guaranteed, speculative, gross,
    guaranteedPct: gross > 0 ? (guaranteed / gross) * 100 : null,
    costRows, labor, totalCost, net, margin,
    // CFO rule in the template: pre-sold money must cover the committed costs. We test it
    // against ALL direct costs (the stricter reading).
    guaranteedCoversCost: gross > 0 || totalCost > 0 ? guaranteed >= totalCost : null,
    menuFoodUsed,
    foodEstimate: (menuFoodUsed && !menu!.complete) || (extras != null && !extras.complete),
  };
}

export type ProposalNumbers = ReturnType<typeof buildProposalNumbers>;

// What the numbers leave out. A blank amount means nobody has given it yet, which is not the same
// as $0: the totals can't include it, so every page that shows a net lists these beside it.
export function openItems(plan: ProposalPlan, menu: MenuFood | null) {
  const costs = plan.expenses.filter(e => e.amount == null && e.label.trim()).map(e => ({ label: e.label, owner: e.owner }));
  if (!plan.staff.some(s => v(s.hours) > 0)) costs.push({ label: "Labor", owner: "" });
  if (plan.useMenuFoodCost ? menu?.costPerGuest == null : !plan.expenses.some(e => /food/i.test(e.label) && e.amount != null)) costs.unshift({ label: "Food", owner: "" });
  const revenue = plan.revenue.filter(r => r.label.trim() && (r.units == null || r.rate == null)).map(r => r.label);
  return { costs, revenue };
}

// The chef's own numbers: ticket and extras against food, nothing that belongs to anyone else.
export function foodMargin(plan: ProposalPlan, menu: MenuFood | null) {
  const price = ticketLine(plan)?.rate ?? null, guests = v(plan.headcount);
  const cost = menu?.costPerGuest ?? null;
  const perGuest = price != null && price > 0 && cost != null ? price - cost : null;
  const extras = menu?.extras ? menu.extras.sales - menu.extras.cost : 0;
  return {
    price, cost, perGuest,
    fcp: price != null && price > 0 && cost != null && menu!.complete ? (cost / price) * 100 : null,
    total: perGuest != null && guests > 0 ? perGuest * guests + extras : null,
    extras,
  };
}

// What still keeps the short proposal from being sent: only things the chef can answer.
export function missingForBrief(plan: ProposalPlan, header: { date: Date | null; venueId: string | null; title: string }, menu: MenuFood | null) {
  const out: { section: string; text: string }[] = [];
  const need = (cond: unknown, section: string, t: string) => { if (!cond) out.push({ section, text: t }); };
  need(header.title.trim(), "brief-event", "Name the event.");
  need(header.date, "brief-event", "Set the event date.");
  need(header.venueId, "brief-event", "Choose the property.");
  need(plan.summary.trim(), "brief-event", "Say what the event is.");
  need(menu, "brief-menu", "Attach the menu.");
  need(v(plan.headcount) > 0, "brief-menu", "Set the number of guests.");
  need(v(ticketLine(plan)?.rate) > 0, "brief-menu", "Set the ticket price.");
  need(!menu || (menu.costPerGuest != null && menu.complete), "brief-menu", "Finish costing the menu, so food cost isn't an estimate.");
  need(plan.kitchenPlan.trim(), "brief-night", "Say how the kitchen will run it.");
  return out;
}

// Paid guests needed for net contribution to reach zero. Profit is linear in the factor:
// profit(f) = f·(S·(1−p) − V) + (F·(1−p) − C), where S = scaling revenue, F = fixed revenue,
// V = per-guest costs, C = fixed costs, p = % of revenue fees.
export function breakEven(plan: ProposalPlan, menu: MenuFood | null): { guests: number | null; gross: number | null; reason?: string } {
  const h = v(plan.headcount);
  if (h <= 0) return { guests: null, gross: null, reason: "Set a target headcount." };
  const at0 = buildProposalNumbers(plan, menu, 0);
  const at1 = buildProposalNumbers(plan, menu, 1);
  const slope = at1.net - at0.net; // net gained per factor unit
  if (at0.net >= 0) return { guests: 0, gross: at0.gross };
  if (slope <= 0) return { guests: null, gross: null, reason: "Each extra guest costs more than they bring in, so it never breaks even." };
  const factor = -at0.net / slope;
  const guests = Math.ceil(factor * h - 1e-9);
  return { guests, gross: buildProposalNumbers(plan, menu, guests / h).gross };
}

export const SCENARIOS = [
  { key: "down", label: "Downside", note: "−20% paid guests", factor: 0.8 },
  { key: "target", label: "Target plan", note: "100%", factor: 1 },
  { key: "up", label: "Upside", note: "+15% paid guests", factor: 1.15 },
] as const;

export function scenarios(plan: ProposalPlan, menu: MenuFood | null) {
  const h = v(plan.headcount);
  return SCENARIOS.map(s => {
    let factor: number = s.factor;
    let capped = false;
    if (plan.capacity != null && plan.capacity > 0 && h > 0 && h * factor > plan.capacity) { factor = plan.capacity / h; capped = true; }
    const n = buildProposalNumbers(plan, menu, factor);
    return { ...s, factor, capped, guests: Math.round(n.guests), gross: n.gross, cost: n.totalCost, net: n.net, margin: n.margin };
  });
}

export function gate2Budget(numbers: ProposalNumbers) {
  return numbers.totalCost;
}

export function staffTotals(plan: ProposalPlan) {
  return {
    headcount: plan.staff.reduce((s, l) => s + v(l.headcount), 0),
    hours: plan.staff.reduce((s, l) => s + v(l.hours), 0),
  };
}

export function channelShareTotal(plan: ProposalPlan) {
  return plan.channels.reduce((s, c) => s + v(c.share), 0);
}

// Calendar date for "T − n days".
export function milestoneDate(eventDate: Date | null, daysOut: number | null) {
  if (!eventDate || daysOut == null) return null;
  return new Date(eventDate.getTime() - daysOut * 86_400_000);
}

export function variance(budget: number, actual: number | null) {
  if (actual == null) return null;
  const diff = actual - budget;
  return { diff, pct: budget !== 0 ? (diff / Math.abs(budget)) * 100 : null };
}

// What still blocks a Gate review. The template: "Incomplete packets will not be accepted for
// Gate 1 review." Each item names the section where it's fixed.
export function missingForGate(plan: ProposalPlan, header: { date: Date | null; venueId: string | null; title: string }, numbers: ProposalNumbers, menuLinked: boolean) {
  const out: { section: string; text: string }[] = [];
  const need = (cond: unknown, section: string, t: string) => { if (!cond) out.push({ section, text: t }); };
  need(header.title.trim(), "control", "Name the event.");
  need(header.date, "control", "Set the event date.");
  need(header.venueId, "control", "Choose the property.");
  need(plan.sponsor.trim(), "control", "Add the lead sponsor.");
  need(plan.summary.trim(), "summary", "Write the executive summary.");
  need(plan.successMetric.trim(), "summary", "Name the one metric of success.");
  need(v(plan.headcount) > 0, "summary", "Set the target headcount.");
  need(plan.objectives.trim(), "rationale", "Explain why we're doing it (objectives).");
  need(plan.segments.some(s => s.start && s.title.trim()), "show", "Put times on the run of show.");
  need(numbers.gross > 0, "revenue", "Add revenue: units and price per line.");
  need(menuLinked || !plan.useMenuFoodCost || plan.expenses.some(e => /food/i.test(e.label) && v(e.amount) > 0), "costs", "Link a custom menu for food cost, or add a food cost line.");
  need(numbers.costRows.some(r => r.amount > 0), "costs", "Add the event costs.");
  need(plan.staff.some(s => v(s.hours) > 0), "staff", "Add staffing hours.");
  need(plan.kitchenPlan.trim(), "logistics", "Describe the kitchen plan.");
  need(plan.risks.some(r => r.mitigation.trim()), "risks", "Add at least one risk mitigation.");
  need(plan.gate1Budget != null, "gates", "Set the Gate 1 budget (pre-approval spend).");
  return out;
}

function fmtMoney(n: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}
function fmtGuests(n: number) {
  return Number(n.toFixed(1)).toString();
}
