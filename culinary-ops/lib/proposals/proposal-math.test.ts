import { test } from "node:test";
import assert from "node:assert/strict";
import { proposalPlanSchema, readPlan, starterPlan, documentRef } from "./proposal";
import { breakEven, buildProposalNumbers, milestoneDate, missingForGate, scenarios, variance } from "./proposal-math";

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
