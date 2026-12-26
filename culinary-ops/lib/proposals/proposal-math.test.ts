import { test } from "node:test";
import assert from "node:assert/strict";
import { money } from "../recipes/costing";
import { proposalPlanSchema, readPlan, starterPlan, documentRef } from "./proposal";
import { applyMenu, menuDiffers, ticketLine, withTicket, type MenuBrief } from "./menu-brief";
import { breakEven, buildProposalNumbers, foodMargin, milestoneDate, missingForGate, openItems, scenarios, variance } from "./proposal-math";

// A small dinner + free concert, numbers chosen so the arithmetic is easy to check by hand.
const plan = proposalPlanSchema.parse({
  headcount: 50,
  capacity: 55,
  fringePct: 20,
  revenue: [
    { id: "t", label: "Dinner + preferred concert seat", units: 50, rate: 100, guaranteed: true, scales: true },
    { id: "s", label: "Sponsor", units: 1, rate: 500, guaranteed: true, scales: false },
    { id: "b", label: "Bar", units: 50, rate: 20, guaranteed: false, scales: true },
  ],
  expenses: [
    { id: "f", label: "Band", kind: "fixed", amount: 1000 },
    { id: "g", label: "Beverage COGS", kind: "per-guest", amount: 5 },
    { id: "p", label: "Card fees", kind: "pct-revenue", amount: 3 },
  ],
  staff: [
    { id: "c", unit: "Culinary", hours: 40, rate: 25 },
    { id: "m", unit: "Marketing", hours: 10, rate: null },
  ],
});
const menu = { name: "Sweethearts", costPerGuest: 20, complete: true };

test("totals: revenue split, food from the menu, fees on gross, loaded labor", () => {
  const n = buildProposalNumbers(plan, menu);
  assert.equal(n.guaranteed, 5500);
  assert.equal(n.speculative, 1000);
  assert.equal(n.gross, 6500);
  // food 1000 + band 1000 + bev 250 + fees 195 + labor 40×25×1.2 = 1200
  assert.equal(n.costRows.find(r => r.kind === "menu")?.amount, 1000);
  assert.equal(n.costRows.find(r => r.key === "p")?.amount, 195);
  assert.equal(n.labor, 1200);
  assert.equal(n.totalCost, 3645);
  assert.equal(n.net, 2855);
  assert.ok(Math.abs(n.margin! - 43.923) < 0.01);
  assert.equal(n.guaranteedCoversCost, true);
});

test("salaried staff are not costed; no menu means no food line", () => {
  const n = buildProposalNumbers(plan, null);
  assert.equal(n.menuFoodUsed, false);
  assert.equal(n.costRows.some(r => r.kind === "menu"), false);
  assert.equal(n.labor, 1200);
});

test("break-even guests make net cross zero", () => {
  const be = breakEven(plan, menu);
  assert.ok(be.guests != null && be.guests > 0 && be.guests < 50);
  const h = 50;
  assert.ok(buildProposalNumbers(plan, menu, be.guests! / h).net >= 0);
  assert.ok(buildProposalNumbers(plan, menu, (be.guests! - 1) / h).net < 0);
});

test("break-even explains when guests lose money", () => {
  const losing = proposalPlanSchema.parse({ ...plan, revenue: [{ id: "t", units: 50, rate: 10, scales: true }] });
  const be = breakEven(losing, menu);
  assert.equal(be.guests, null);
  assert.match(be.reason!, /never breaks even/);
});

test("upside scenario is capped at capacity", () => {
  const [down, target, up] = scenarios(plan, menu);
  assert.equal(down.guests, 40);
  assert.equal(target.guests, 50);
  assert.equal(up.guests, 55);
  assert.equal(up.capped, true);
  assert.ok(down.net < target.net && target.net < up.net);
});

test("milestones count back from the event date; variance is signed", () => {
  const d = milestoneDate(new Date("2027-02-13T00:00:00Z"), 14)!;
  assert.equal(d.toISOString().slice(0, 10), "2027-01-30");
  assert.deepEqual(variance(100, 120), { diff: 20, pct: 20 });
  assert.equal(variance(100, null), null);
});

test("a fresh starter plan lists what's missing for Gate 1", () => {
  const p = starterPlan();
  const missing = missingForGate(p, { date: null, venueId: null, title: "" }, buildProposalNumbers(p, null), false);
  assert.ok(missing.length > 10);
  assert.ok(missing.some(m => m.text.includes("headcount")));
  assert.equal(p.signoffs.filter(s => s.gate === 2).length, 4);
});

test("bad stored JSON reads as an empty plan, and the reference fills in", () => {
  assert.equal(readPlan({ headcount: "lots" }).headcount, null);
  assert.equal(documentRef(new Date("2027-02-13T00:00:00Z"), "STA", "sweet"), "FHG-DOC-2027-STA-SWEET");
});

const brief = (patch: Partial<MenuBrief> = {}): MenuBrief => ({ style: "TICKETED", guestCount: 60, pricePerGuest: 65, targetFcp: 30, lowCost: 8, suggestedPrice: 60, sections: [], ...patch });

test("attaching a menu fills blank guests and ticket price, and never replaces an entry", () => {
  const p = applyMenu(starterPlan(), brief());
  assert.deepEqual([p.headcount, ticketLine(p)!.units, ticketLine(p)!.rate], [60, 60, 65]);
  const kept = applyMenu(withTicket(starterPlan(), { guests: 40, price: 75 }), brief());
  assert.deepEqual([kept.headcount, ticketLine(kept)!.units, ticketLine(kept)!.rate], [40, 40, 75]);
  assert.equal(menuDiffers(kept, brief()), true);
  const taken = applyMenu(kept, brief(), true);
  assert.deepEqual([taken.headcount, ticketLine(taken)!.units, ticketLine(taken)!.rate], [60, 60, 65]);
  assert.equal(menuDiffers(taken, brief()), false);
  assert.equal(ticketLine(applyMenu(starterPlan(), brief({ style: "A_LA_CARTE" })))!.rate, null, "an à la carte menu has no ticket price");
});

test("guests drive ticket units unless the line has its own count", () => {
  assert.equal(ticketLine(withTicket(plan, { guests: 60 }))!.units, 60);
  const own = { ...plan, revenue: plan.revenue.map(r => r.id === "t" ? { ...r, units: 30 } : r) };
  assert.equal(ticketLine(withTicket(own, { guests: 60 }))!.units, 30);
  assert.equal(withTicket({ ...plan, revenue: [] }, { price: 50 }).revenue[0].rate, 50, "a missing ticket line is made");
});

test("a blank cost is still to come, not $0; an entered 0 is settled", () => {
  const p = applyMenu(starterPlan(), brief());
  const open = openItems(p, { ...menu, brief: brief() });
  assert.ok(open.costs.some(c => c.label === "Beverage COGS" && c.owner === "Beverage Director"));
  assert.ok(open.costs.some(c => c.label === "Labor"));
  assert.ok(!open.costs.some(c => c.label === "Food"));
  assert.deepEqual(open.revenue, ["Sponsorship", "Bar sales"]);
  const settled = { ...p, expenses: p.expenses.map(e => ({ ...e, amount: 0 })), staff: [{ ...p.staff[0], hours: 10, rate: 20 }] };
  assert.deepEqual(openItems(settled, menu).costs, []);
  assert.deepEqual(openItems(settled, null).costs.map(c => c.label), ["Food"]);
});

test("menu extras add their sales and food cost to the totals and the food margin", () => {
  const withExtras = { ...menu, extras: { sales: 300, cost: 100, complete: true } };
  const before = buildProposalNumbers(plan, menu), after = buildProposalNumbers(plan, withExtras);
  assert.equal(after.gross - before.gross, 300);
  assert.equal(after.costRows.find(r => r.key === "menu-extras")!.amount, 100);
  const food = foodMargin(plan, withExtras);
  assert.deepEqual([food.perGuest, food.fcp, food.total], [80, 20, 80 * 50 + 200]);
  assert.equal(foodMargin(plan, { ...menu, complete: false }).fcp, null, "no food cost % on an estimate");
});

test("whole-dollar money formats instead of throwing", () => {
  assert.equal(money(2450.4, 0), "$2,450");
  assert.equal(money(2450.4), "$2,450.40");
});
