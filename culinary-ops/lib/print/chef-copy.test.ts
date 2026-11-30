import assert from "node:assert/strict";
import test from "node:test";
import { collectPacketRecipes, formatMinutes, makeAheadList, NO_STATION, stationIndex, type ChefCopyNode } from "./chef-copy";

const node = (id: string, extra: Partial<ChefCopyNode> = {}): ChefCopyNode => ({
  id, name: id, yieldQty: 1, yieldUnit: "qt", components: [], ...extra,
});

test("sums sub-recipe batches across every dish that uses it", () => {
  const sauce = node("Sauce", { station: "Sauté", prepMinutes: 20, cookMinutes: 40 });
  const a = node("Pasta", { station: "Sauté", components: [{ childId: "Sauce", quantity: 2, unit: "qt" }] });
  const b = node("Gnocchi", { station: "Sauté", components: [{ childId: "Sauce", quantity: 1, unit: "qt" }] });
  const byId = new Map([sauce, a, b].map((n) => [n.id, n]));
  const list = collectPacketRecipes([{ node: a, totalBatches: 3 }, { node: b, totalBatches: 2 }], byId);
  const s = list.find((r) => r.id === "Sauce")!;
  assert.equal(s.batches, 8); // 2 qt × 3 + 1 qt × 2
  assert.equal(s.subRecipe, true);
  assert.equal(s.minutes, 60);
  assert.equal(list.find((r) => r.id === "Pasta")!.subRecipe, false);
});

test("a cycle does not loop forever", () => {
  const x = node("X", { components: [{ childId: "Y", quantity: 1, unit: "qt" }] });
  const y = node("Y", { components: [{ childId: "X", quantity: 1, unit: "qt" }] });
  const list = collectPacketRecipes([{ node: x, totalBatches: 1 }], new Map([[x.id, x], [y.id, y]]));
  assert.deepEqual(list.map((r) => r.id).sort(), ["X", "Y"]);
});

test("make-ahead list puts the longest first and flags missing times", () => {
  const byId = new Map([
    node("Brisket", { cookMinutes: 720 }), node("Slaw", { prepMinutes: 20 }), node("Rub"), node("Beans", { prepMinutes: 30, cookMinutes: 90 }),
  ].map((n) => [n.id, n]));
  const recipes = collectPacketRecipes([...byId.values()].map((n) => ({ node: n, totalBatches: 1 })), byId);
  const { timed, missingTime } = makeAheadList(recipes);
  assert.deepEqual(timed.map((r) => r.name), ["Brisket", "Beans", "Slaw"]);
  assert.deepEqual(missingTime.map((r) => r.name), ["Rub"]);
});

test("station index sorts stations and puts unassigned last", () => {
  const byId = new Map([node("Pie", { station: "Pastry" }), node("Toast"), node("Aioli", { station: "Garde Manger" })].map((n) => [n.id, n]));
  const recipes = collectPacketRecipes([...byId.values()].map((n) => ({ node: n, totalBatches: 1 })), byId);
  assert.deepEqual(stationIndex(recipes).map((g) => g.station), ["Garde Manger", "Pastry", NO_STATION]);
});

test("formats minutes", () => {
  assert.equal(formatMinutes(45), "45 min");
  assert.equal(formatMinutes(120), "2 h");
  assert.equal(formatMinutes(150), "2 h 30 min");
});
