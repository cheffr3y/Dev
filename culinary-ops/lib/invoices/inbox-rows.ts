import type { Prisma } from "@prisma/client";

/** What the inbox needs to describe an invoice: what's saved and confirmed, then what the scan read. */
export const inboxRowSelect = {
  id: true, filename: true, invoiceNumber: true, reviewState: true, lineRevision: true, candidateLineCount: true, reviewedCandidateCount: true, invoiceDate: true, invoiceTotalCents: true, scanVendorId: true, scanDate: true, scanNumber: true, scanTotalCents: true,
  vendor: { select: { name: true } },
  foodExpense: { select: { voided: true, amountCents: true, invoiceDate: true, invoiceLineRevision: true } },
  purchaseLines: { where: { voided: false }, orderBy: [{ invoiceDate: "desc" }, { id: "asc" }], select: { invoiceDate: true, amountCents: true, countsAsFood: true, vendor: { select: { name: true } } } },
} satisfies Prisma.InvoiceDocumentSelect;
type InboxDocument = Prisma.InvoiceDocumentGetPayload<{ select: typeof inboxRowSelect }>;

/** The vendor the inbox shows: recorded on the invoice, else carried by its saved lines, else read from the scan of an unfinished invoice. */
export const invoiceFromVendor = (ids: string[]): Prisma.InvoiceDocumentWhereInput => ({ OR: [
  { vendorId: { in: ids } },
  { vendorId: null, purchaseLines: { some: { voided: false, vendorId: { in: ids } } } },
  { vendorId: null, purchaseLines: { none: { voided: false } }, reviewState: { not: "COMPLETE" }, scanVendorId: { in: ids } },
] });

/** `guessed` names the values that only the scan supplied. A finished invoice shows confirmed values or nothing. */
export function inboxRow(document: InboxDocument, vendors: { id: string; name: string }[]) {
  const { purchaseLines: lines, reviewState } = document;
  const expense = document.foodExpense && !document.foodExpense.voided ? document.foodExpense : null;
  const food = lines.filter(line => line.countsAsFood);
  const saved = {
    vendor: document.vendor?.name ?? lines[0]?.vendor.name ?? null,
    date: lines[0]?.invoiceDate ?? expense?.invoiceDate ?? document.invoiceDate,
    number: document.invoiceNumber,
    totalCents: document.invoiceTotalCents,
  };
  const scan = reviewState === "COMPLETE" ? null : { vendor: vendors.find(vendor => vendor.id === document.scanVendorId)?.name ?? null, date: document.scanDate, number: document.scanNumber, totalCents: document.scanTotalCents };
  const guess = (key: keyof typeof saved) => saved[key] == null && scan?.[key] != null;
  return {
    id: document.id, filename: document.filename, reviewState,
    vendor: saved.vendor ?? scan?.vendor ?? null, date: saved.date ?? scan?.date ?? null, number: saved.number ?? scan?.number ?? null, totalCents: saved.totalCents ?? scan?.totalCents ?? null,
    guessed: { vendor: guess("vendor"), date: guess("date"), number: guess("number"), totalCents: guess("totalCents") },
    // Food lines only, so it can be less than the invoice total.
    foodCents: expense ? expense.amountCents : food.length ? food.reduce((sum, line) => sum + line.amountCents, 0) : null,
    accounting: expense ? expense.invoiceLineRevision === document.lineRevision ? "Confirmed" : "Reconfirmation needed"
      : food.length ? "Not confirmed" : ["COMPLETE", "READY"].includes(reviewState) ? "No food lines" : null,
    progress: reviewState === "COMPLETE" ? null
      : document.candidateLineCount ? `${document.reviewedCandidateCount} of ${document.candidateLineCount} lines done`
      : lines.length ? `${lines.length} ${lines.length === 1 ? "line" : "lines"} saved` : "No lines read yet",
  };
}
export type InboxRow = ReturnType<typeof inboxRow>;
