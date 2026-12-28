import assert from "node:assert/strict";
import test from "node:test";
import { dishValues, readDishChange, sameDishValue } from "./custom-menu-dish";

const dish = dishValues({ portionQty: 6, portionUnit: "oz", totalQty: null, totalUnit: null, menuPrice: 14.5, expectedOrders: null, sortOrder: 0, section: "Mains", role: null, menuTitle: null, menuDescription: null });
const read = (patch: Parameters<typeof readDishChange>[1], style = "A_LA_CARTE") => readDishChange(dish, patch, style);

test("only changed fields come back, with blanks cleared", () => {
  assert.deepEqual(read({ menuPrice: " 15.00 " }), { ok: true, data: { menuPrice: 15 } });
  assert.deepEqual(read({ menuPrice: "", menuTitle: "  " }), { ok: true, data: { menuPrice: null, menuTitle: null } });
  assert.deepEqual(read({}), { ok: true, data: {} });
});

test("half-typed, negative and missing amounts are refused with a plain reason", () => {
  for (const patch of [{ menuPrice: "1e" }, { menuPrice: "-1" }, { portionQty: "" }, { portionQty: "0" }, { sortOrder: "1.5" }, { sortOrder: "" }, { section: " " }, { role: "FREE" }]) {
    assert.equal(read(patch).ok, false, JSON.stringify(patch));
  }
});

test("a per-guest dish needs a portion or a total, and other edits don't depend on it", () => {
  assert.equal(read({ portionQty: "" }, "PER_GUEST").ok, false);
  assert.equal(read({ portionQty: "", totalQty: "3", totalUnit: "lb" }, "PER_GUEST").ok, true);
  assert.equal(readDishChange({ ...dish, portionQty: "" }, { menuTitle: "Brisket" }, "A_LA_CARTE").ok, true);
});

test("the same number typed differently is not a change", () => {
  assert.equal(sameDishValue("menuPrice", "6.50", "6.5"), true);
  assert.equal(sameDishValue("menuPrice", "", "0"), false);
  assert.equal(sameDishValue("menuTitle", "1.0", "1"), false);
});
