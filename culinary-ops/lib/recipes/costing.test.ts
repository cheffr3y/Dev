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
