import test from "node:test";
import assert from "node:assert/strict";
import { readInvoiceDate, readInvoiceDetails } from "./invoice-details";
import { parseInvoiceText } from "./invoice-parser";

const vendors = [{ id: "harbor", name: "Harbor Fish" }, { id: "market", name: "Harbor Fish Market, Inc." }, { id: "green", name: "Green & Gold Produce Co." }, { id: "oak", name: "Oak" }, { id: "route", name: "Route66 Meats" }];
const read = (text: string) => readInvoiceDetails(parseInvoiceText([{ page: 1, text }]), vendors);

test("a clear invoice gives all four details", () => {
  assert.deepEqual(read(["GREEN AND GOLD PRODUCE COMPANY", "INVOICE No. AB-55012", "INV DATE 11/02/2026", "NET DUE DATE 11/16/2026", "QTY ITEM DESCRIPTION PRICE EXTENDED",
    "2 CS 77412 PEELED GARLIC 4/5LB 60.00 120.00", "SUB TOTAL 120.00", "FUEL SURCHARGE 5.00", "INVOICE TOTAL $1,125.00 USD"].join("\n")),
  { vendorId: "green", date: "2026-11-02", number: "AB-55012", totalCents: 112500 });
  assert.deepEqual(read("2 CS 77412 PEELED GARLIC 60.00 120.00"), { vendorId: null, date: null, number: null, totalCents: null });
});

test("dates are read month first in the usual spellings, and two answers are no answer", () => {
  for (const [text, date] of [["INVOICE DATE: 3/4/26", "2026-03-04"], ["INVOICE DATE 2026-03-04", "2026-03-04"], ["Invoice Date: March 4, 2026", "2026-03-04"], ["INV DATE 04-MAR-2026", "2026-03-04"], ["DATE: 03/04/2026", "2026-03-04"],
    ["INVOICE 55012 DATE 03/04/2026", "2026-03-04"], ["11/02/2026\nInvoice No. 12345 INV DATE", "2026-11-02"], ["DATE 03/01/2026\nINVOICE DATE 03/04/2026", "2026-03-04"],
    ["DUE DATE 03/04/2026", null], ["SHIP DATE: 03/04/2026\nORDER DATE: 03/03/2026", null], ["INV DATE 2/31/2026", null], ["INVOICE DATE 25/12/2026", null], ["INV DATE 11/02/2026\nINVOICE DATE 11/03/2026", null]] as const)
    assert.equal(readInvoiceDate(text), date, text);
});

test("invoice numbers need a label, and other numbers on the page aren't taken for one", () => {
  for (const [text, number] of [["INVOICE # 55012", "55012"], ["Invoice Number: sb-1204/7", "SB-1204/7"], ["INV#0055012", "0055012"], ["INVOICE 55012", "55012"], ["INVOICE NO 55012\nPAGE 2\nINVOICE NO 55012", "55012"],
    ["CUSTOMER NO INVOICE NO INVOICE DATE\n100234 55012 03/04/2026", "55012"], ["INVOICE # DATE\n55012 03/04/2026", "55012"],
    ["CUSTOMER NO INVOICE NO TERMS\n100234 55012 NET 30", null], ["INVOICE DATE 03/04/2026", null], ["INVOICE TOTAL 125.00", null], ["INVOICE 125.00", null], ["CUSTOMER NO 100234\nPO # 7788", null], ["INVOICE NO 55012\nINVOICE NO 55013", null]] as const)
    assert.equal(read(text).number, number, text);
  assert.equal(read("CUSTOMER NO INVOICE NO INVOICE DATE\n100234 55012 03/04/2026").date, "2026-03-04");
});

test("the total is the amount to pay, not a subtotal, tax, page or case total", () => {
  for (const [text, cents] of [["TOTAL 150.64 USD", 15064], ["TOTAL $100.00 USD", 10000], ["INVOICE TOTAL\n$1,234.56", 123456], ["Amount Due: $45.10", 4510], ["SUB TOTAL 90.00\nTAX TOTAL 5.00\nTOTAL 95.00", 9500],
    ["BALANCE DUE 900.00\nINVOICE TOTAL 95.00", 9500], ["INVOICE TOTAL (45.10)", -4510], ["TOTAL DUE -45.10", -4510], ["TOTALS: CASES 4.000 PIECES 2.000 WEIGHT 50.00", null], ["SUBTOTAL 90.00", null], ["PAGE TOTAL 90.00", null],
    ["TOTAL CASES 12.00", null], ["TOTAL 90.00\nTOTAL 95.00", null], ["TOTAL 0.00", null], ["TOTAL 95.OO", null], ["TOTAL 999,999,999,999.00", null]] as const)
    assert.equal(read(text).totalCents, cents, text);
});

test("a vendor is matched by its whole name, from the top of the page before the rest", () => {
  assert.equal(read("HARBOR FISH MARKET\nINVOICE 55012").vendorId, "market", "the longer name wins");
  assert.equal(read("HARBOR FISH\nREMIT TO GREEN & GOLD PRODUCE").vendorId, null, "two vendors are no answer");
  assert.equal(read("HARBOR FISH\nQTY ITEM DESCRIPTION PRICE\n1 CS 100234 GREEN & GOLD PRODUCE BOX 10.00 10.00").vendorId, "harbor");
  assert.equal(read("ACME\nQTY ITEM DESCRIPTION PRICE\n1 CS 100234 HARBOR FISH CAKES 10.00 10.00").vendorId, null, "a brand on a product row is not the vendor");
  assert.equal(read("ACME\nQTY ITEM DESCRIPTION PRICE\n1 CS 100234 LEMONS 10.00 10.00\nSUB TOTAL 10.00\nREMIT TO: HARBOR FISH").vendorId, "harbor");
  assert.equal(read("ROUTE66 MEATS\nINVOICE 55012\nFUEL SURCHARGE 7.00").vendorId, "route", "a heading with digits is not a product row");
  assert.equal(read("HARBOR FISHERIES\nOAK PARK").vendorId, null, "part of a word, or a very short name, is not a match");
});
