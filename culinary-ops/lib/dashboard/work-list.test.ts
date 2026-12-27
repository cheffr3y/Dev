import assert from "node:assert/strict";
import test from "node:test";
import { buildWorkList, type WorkPlan } from "./work-list";

const today = new Date("2026-12-01T00:00:00Z");
const day = (n: number) => new Date(today.getTime() + n * 86400000);
const plan = (patch: Partial<WorkPlan> & Pick<WorkPlan, "kind" | "id" | "name">): WorkPlan => ({ date: day(0), href: `/x/${patch.id}`, guestCount: 50, dishes: 4, ...patch });
const noGaps = { unpriced: [], stale: [], unreviewed: [], reviewStale: [] };

test("ranks plan problems in the next 72 hours first, then invoices needing attention, then this week, then reviews (roadmap 4.9)", () => {
  const { items, next72 } = buildWorkList(today, [
    plan({ kind: "Banquet", id: "later", name: "Later Wedding", date: day(5), guestCount: 0 }),
    plan({ kind: "Banquet", id: "miller", name: "Miller Wedding", date: day(1), beoChanges: { fields: 3, paxDelta: 12 } }),
    plan({ kind: "Event", id: "gala", name: "Gala", date: day(2), dishes: null, linked: false }),
    plan({ kind: "Custom menu", id: "bbq", name: "Staff BBQ", date: day(0), dishes: 0 }),
    plan({ kind: "Festival", id: "fest", name: "Oktoberfest", date: day(1), guestCount: null }),
    plan({ kind: "Banquet", id: "past", name: "Past Party", date: day(-1), guestCount: 0 }),
  ], { needsAttention: 2, toReview: 3, readyToFinish: 1 }, { unpriced: ["Butter"], stale: ["Flour", "Salt", "Sugar", "Eggs"], unreviewed: ["Ketchup"], reviewStale: ["Mayo"] });

  assert.deepEqual(items.map(i => [i.level, i.key]), [
    ["now", "dishes:bbq"], ["now", "beo:miller"], ["now", "link:gala"], ["now", "invoices:attention"],
    ["soon", "pax:later"], ["soon", "prices:missing"],
    ["review", "invoices:review"], ["review", "prices:stale"], ["review", "labels"],
  ]);
  const beo = items.find(i => i.key === "beo:miller")!;
  assert.equal(beo.title, "Miller Wedding: BEO changed after it was locked");
  assert.match(beo.detail, /3 changed fields · pax \+12\. Reprint the prep sheet\./); assert.equal(beo.href, "/x/miller/prep-sheet");
  assert.equal(items.find(i => i.key === "prices:stale")!.detail, "Flour, Salt, Sugar and 1 more. Last price is over the stale limit.");
  assert.equal(items.find(i => i.key === "invoices:review")!.title, "4 invoices to review");
  assert.equal(items.find(i => i.key === "labels")!.title, "2 allergen labels on this week's dishes not checked");
  assert.deepEqual(next72.map(p => p.id), ["bbq", "miller", "fest", "gala"], "the next 72 hours, in date order; past plans left out");
});

test("same-named ingredients count as separate records, in the number and in the words", () => {
  const { items } = buildWorkList(today, [], null, { ...noGaps, unpriced: ["Butter", "Butter"], unreviewed: ["Bun", "Butter", "Butter", "Chips", "Salt"], reviewStale: ["Butter"] });
  const labels = items.find(i => i.key === "labels")!;
  assert.equal(labels.title, "6 allergen labels on this week's dishes not checked");
  assert.match(labels.detail, /^Bun, Butter \(3 records\), Chips and 1 more\./);
  assert.match(items.find(i => i.key === "prices:missing")!.title, /^2 ingredients /);
});

test("a quiet week has an empty list, and staff see no invoice items", () => {
  const { items } = buildWorkList(today, [plan({ kind: "Banquet", id: "ok", name: "Fine" })], null, noGaps);
  assert.deepEqual(items, []);
});

test("an à la carte menu asks for expected orders instead of guests; other plans still ask for guests", () => {
  const menu = (id: string, patch: Partial<WorkPlan>) => plan({ kind: "Custom menu", id, name: id, ...patch });
  const { items } = buildWorkList(today, [
    menu("orders-in", { guestCount: null, orders: 65 }),
    menu("orders-missing", { guestCount: null, orders: 0 }),
    menu("no-dishes", { guestCount: null, orders: 0, dishes: 0 }),
    menu("guests-in", { guestCount: 40 }),
    menu("guests-missing", { guestCount: 0 }),
  ], null, noGaps);
  assert.deepEqual(items.map(i => i.key).sort(), ["dishes:no-dishes", "orders:orders-missing", "pax:guests-missing"]);
  assert.match(items.find(i => i.key === "orders:orders-missing")!.title, /expected orders not entered/);
});
