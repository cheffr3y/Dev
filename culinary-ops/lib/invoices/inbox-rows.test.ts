import test from "node:test";
import assert from "node:assert/strict";
import { inboxRow as readRow } from "./inbox-rows";

const day = (value: string) => new Date(`${value}T00:00:00Z`);
const line = (amountCents: number, countsAsFood = true, date = "2026-03-04") => ({ invoiceDate: day(date), amountCents, countsAsFood, vendor: { name: "Line Produce" } });
const base = { id: "one", filename: "scan.pdf", invoiceNumber: null, reviewState: "COMPLETE", lineRevision: 2, candidateLineCount: 3, reviewedCandidateCount: 3, invoiceDate: null, invoiceTotalCents: null, scanVendorId: null, scanDate: null, scanNumber: null, scanTotalCents: null, vendor: null, foodExpense: null, purchaseLines: [] };
const inboxRow = (document: Parameters<typeof readRow>[0]) => readRow(document, [{ id: "scanned", name: "Scanned Meats" }]);
const expense = { voided: false, amountCents: 5000, invoiceDate: day("2026-03-01"), invoiceLineRevision: 2 };

test("an invoice with no vendor of its own takes the vendor and date from its saved lines", () => {
  const row = inboxRow({ ...base, purchaseLines: [line(1200), line(300, false)] });
  assert.equal(row.vendor, "Line Produce"); assert.deepEqual(row.date, day("2026-03-04"));
  assert.equal(row.foodCents, 1200, "lines that aren't food are left out"); assert.equal(row.accounting, "Not confirmed");
  assert.equal(inboxRow({ ...base, vendor: { name: "Recorded Foods" }, purchaseLines: [line(1200)] }).vendor, "Recorded Foods");
});

test("the confirmed food expense wins over adding up lines, and a voided one is ignored", () => {
  const confirmed = inboxRow({ ...base, foodExpense: expense, purchaseLines: [line(1200)] });
  assert.equal(confirmed.foodCents, 5000); assert.equal(confirmed.accounting, "Confirmed");
  assert.equal(inboxRow({ ...base, foodExpense: { ...expense, invoiceLineRevision: 1 } }).accounting, "Reconfirmation needed");
  assert.deepEqual(inboxRow({ ...base, foodExpense: expense }).date, day("2026-03-01"), "the expense fills the date when there are no lines");
  const voided = inboxRow({ ...base, foodExpense: { ...expense, voided: true } });
  assert.equal(voided.foodCents, null); assert.equal(voided.date, null); assert.equal(voided.accounting, "No food lines");
});

test("an unread invoice has no details, and progress shows only until it's complete", () => {
  const unread = inboxRow({ ...base, reviewState: "NEEDS_REVIEW", candidateLineCount: 0, reviewedCandidateCount: 0 });
  assert.deepEqual([unread.vendor, unread.date, unread.number, unread.foodCents, unread.accounting, unread.progress], [null, null, null, null, null, "No lines read yet"]);
  assert.equal(inboxRow({ ...base, reviewState: "IN_PROGRESS", reviewedCandidateCount: 1 }).progress, "1 of 3 lines done");
  assert.equal(inboxRow({ ...base, reviewState: "READY", candidateLineCount: 0, purchaseLines: [line(100)] }).progress, "1 line saved");
  assert.equal(inboxRow(base).progress, null);
});

test("what the scan read is shown as a guess until it's confirmed, and never on a finished invoice", () => {
  const scanned = { ...base, reviewState: "IN_PROGRESS", scanVendorId: "scanned", scanDate: day("2026-03-02"), scanNumber: "55012", scanTotalCents: 9900 };
  const row = inboxRow(scanned);
  assert.deepEqual([row.vendor, row.date, row.number, row.totalCents], ["Scanned Meats", day("2026-03-02"), "55012", 9900]);
  assert.deepEqual(row.guessed, { vendor: true, date: true, number: true, totalCents: true });
  const partly = inboxRow({ ...scanned, invoiceNumber: "55013", invoiceTotalCents: 0, purchaseLines: [line(1200)] });
  assert.deepEqual([partly.vendor, partly.date, partly.number, partly.totalCents], ["Line Produce", day("2026-03-04"), "55013", 0]);
  assert.deepEqual(partly.guessed, { vendor: false, date: false, number: false, totalCents: false });
  const finished = inboxRow({ ...scanned, reviewState: "COMPLETE" });
  assert.deepEqual([finished.vendor, finished.date, finished.number, finished.totalCents], [null, null, null, null]);
  assert.equal(inboxRow({ ...scanned, scanVendorId: "deleted" }).vendor, null, "a deleted vendor stops matching");
  assert.equal(row.foodCents, null, "a guessed total is never food spending");
});
