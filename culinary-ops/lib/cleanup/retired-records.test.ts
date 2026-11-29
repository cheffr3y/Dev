import assert from "node:assert/strict";
import test from "node:test";
import { retiredRecordsCsv } from "./retired-records";

test("retired records export quotes cells and defuses spreadsheet formulas", () => {
  const csv = retiredRecordsCsv([
    { record: "Inventory", venue: "The Station", guide: "", vendor: "", ingredient: 'Butter, "unsalted"', onHand: 5, par: 2, unit: "lb", sort: null, updatedAt: new Date("2026-01-02T03:04:05Z") },
    { record: "Order guide line", venue: "Annex", guide: "=HYPERLINK(1)", vendor: "Sysco", ingredient: "Flour", onHand: null, par: 16, unit: "oz", sort: 0, updatedAt: null },
  ]);
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[0], '"Record","Venue","Order guide","Vendor","Ingredient","On hand","Par","Unit","Sort","Last updated"');
  assert.equal(lines[1], '"Inventory","The Station","","","Butter, ""unsalted""","5","2","lb","","2026-01-02T03:04:05.000Z"');
  assert.equal(lines[2], '"Order guide line","Annex","\'=HYPERLINK(1)","Sysco","Flour","","16","oz","0",""');
});

test("an empty export still has its header row", () => {
  assert.equal(retiredRecordsCsv([]).split("\r\n")[0].startsWith('"Record"'), true);
});
