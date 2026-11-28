import test from "node:test";
import assert from "node:assert/strict";
import { unitMoney } from "./costing";

test("list-row unit costs use as few decimals as stay meaningful", () => {
  assert.equal(unitMoney(1.10102), "$1.10");
  assert.equal(unitMoney(0.4805), "$0.481");
  assert.equal(unitMoney(0.00123), "$0.00123");
  assert.equal(unitMoney(0), "$0.00");
  assert.equal(unitMoney(null), "—");
});

test("cost status marks a total complete only when every input supports it", async () => {
  const { buildCostStatus } = await import("./costing");
  const priced = { unitCost: 4, unit: "lb", measurementReviewedAt: null };
  const recipe = (id: string, extra: Partial<{ yieldQty: number; items: unknown[]; components: unknown[] }> = {}) => ({ id, yieldQty: 4, yieldUnit: "each", items: [], components: [], ...extra }) as never;
  const status = buildCostStatus([
    recipe("ok", { items: [{ quantity: 2, unit: "lb", item: priced }] }),
    recipe("empty"),
    recipe("unpriced", { items: [{ quantity: 2, unit: "lb", item: { ...priced, unitCost: 0 } }] }),
    recipe("badUnit", { items: [{ quantity: 2, unit: "each", item: priced }] }),
    recipe("parent", { components: [{ childId: "unpriced", quantity: 4, unit: "each" }] }),
    recipe("goodParent", { components: [{ childId: "ok", quantity: 2, unit: "each" }] }),
    recipe("orphan", { components: [{ childId: "gone", quantity: 1, unit: "each" }] }),
    recipe("a", { components: [{ childId: "b", quantity: 1, unit: "each" }] }),
    recipe("b", { components: [{ childId: "a", quantity: 1, unit: "each" }] }),
    recipe("noYield", { yieldQty: 0, items: [{ quantity: 2, unit: "lb", item: priced }] }),
  ]);
  assert.deepEqual(status.get("ok"), { total: 8, complete: true, blockers: [] });
  assert.equal(status.get("goodParent")!.complete, true);
  assert.equal(status.get("goodParent")!.total, 4);
  for (const [id, blocker] of [["empty", "No ingredients yet"], ["unpriced", "Missing ingredient price"], ["badUnit", "Unit can't convert to the ingredient's cost unit"],
    ["parent", "Incomplete sub-recipe"], ["orphan", "Missing sub-recipe"], ["a", "Recipe cycle"], ["noYield", "Invalid yield"]] as const) {
    assert.equal(status.get(id)!.complete, false, `${id} is incomplete`);
    assert.ok(status.get(id)!.blockers.includes(blocker), `${id}: ${blocker}`);
  }
});
