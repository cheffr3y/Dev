import test from "node:test";
import assert from "node:assert/strict";
import { guestLabel } from "./guest-count";

test("an unentered guest count reads as not entered, not zero", () => {
  assert.equal(guestLabel(0), "guests not entered");
  assert.equal(guestLabel(0, "pax"), "pax not entered");
  assert.equal(guestLabel(1250), "1,250 guests");
});
