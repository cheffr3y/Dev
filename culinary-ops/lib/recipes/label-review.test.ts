import test from "node:test";
import assert from "node:assert/strict";
import { labelReviewGaps, labelReviewText } from "./label-review";

const now = new Date("2026-11-28T12:00:00Z");
test("label review gaps walk sub-recipes, count each ingredient once and skip unknown snapshot dates", () => {
  const byId = new Map([
    ["sauce", { items: [{ key: "mayo", allergenReviewedAt: null }, { key: "lemon", allergenReviewedAt: new Date("2026-10-01") }], byproductUses: undefined, components: [] }],
    ["sandwich", { items: [{ key: "bread", allergenReviewedAt: new Date("2026-01-01") }, { key: "mayo", allergenReviewedAt: null }, { key: "snapshot", allergenReviewedAt: undefined }], byproductUses: undefined, components: [{ childId: "sauce" }, { childId: "sauce" }] }],
  ]);
  const gaps = labelReviewGaps("sandwich", byId, now);
  assert.deepEqual(gaps, { unreviewed: 1, overdue: 1 }, "mayo once (never checked), bread once (over 6 months), snapshot unknown");
  assert.equal(labelReviewText(gaps), "1 ingredient label not checked, 1 overdue for review — verify before serving");
  assert.equal(labelReviewText({ unreviewed: 0, overdue: 0 }), null);
});
