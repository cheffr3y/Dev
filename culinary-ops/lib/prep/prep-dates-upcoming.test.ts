import test from "node:test";
import assert from "node:assert/strict";
import { businessDate, isUpcomingPlan } from "./prep-dates";

// A banquet on Mon Dec 7, 2026 is stored as the label 2026-12-07T00:00:00Z.
const banquet = businessDate("2026-12-07");

test("a plan stays upcoming the evening before, even after midnight UTC", () => {
  // Sun Dec 6, 7:00 pm Central = Mon Dec 7, 01:00 UTC. Old logic called this "past".
  assert.equal(isUpcomingPlan(banquet, new Date("2026-12-07T01:00:00Z")), true);
});

test("a plan stays upcoming all through its own day in Chicago", () => {
  assert.equal(isUpcomingPlan(banquet, new Date("2026-12-07T14:00:00Z")), true); // 8:00 am Central
  assert.equal(isUpcomingPlan(banquet, new Date("2026-12-08T05:30:00Z")), true); // 11:30 pm Central
});

test("a plan becomes past once its Chicago day is over", () => {
  assert.equal(isUpcomingPlan(banquet, new Date("2026-12-08T06:30:00Z")), false); // 12:30 am Central, Dec 8
});

test("daylight-saving dates follow Chicago too", () => {
  const july = businessDate("2027-07-04");
  assert.equal(isUpcomingPlan(july, new Date("2027-07-05T04:30:00Z")), true);  // 11:30 pm CDT, Jul 4
  assert.equal(isUpcomingPlan(july, new Date("2027-07-05T05:30:00Z")), false); // 12:30 am CDT, Jul 5
});
