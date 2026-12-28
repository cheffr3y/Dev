import type { Prisma } from "@prisma/client";

/** What the inbox needs to describe an invoice from what's already saved: no new reading, no new fields. */
export const inboxRowSelect = {
  id: true, filename: true, invoiceNumber: true, reviewState: true, lineRevision: true, candidateLineCount: true, reviewedCandidateCount: true,
  vendor: { select: { name: true } },
  foodExpense: { select: { voided: true, amountCents: true, invoiceDate: true, invoiceLineRevision: true } },
  purchaseLines: { where: { voided: false }, orderBy: [{ invoiceDate: "desc" }, { id: "asc" }], select: { invoiceDate: true, amountCents: true, countsAsFood: true, vendor: { select: { name: true } } } },
} satisfies Prisma.InvoiceDocumentSelect;
type InboxDocument = Prisma.InvoiceDocumentGetPayload<{ select: typeof inboxRowSelect }>;

/** The vendor recorded on the invoice, or the one its saved lines carry (they must all share one). */
export const invoiceFromVendor = (vendor: Prisma.VendorWhereInput): Prisma.InvoiceDocumentWhereInput =>
  ({ OR: [{ vendor }, { vendorId: null, purchaseLines: { some: { voided: false, vendor } } }] });

export function inboxRow(document: InboxDocument) {
  const { purchaseLines: lines, reviewState } = document;
  const expense = document.foodExpense && !document.foodExpense.voided ? document.foodExpense : null;
  const food = lines.filter(line => line.countsAsFood);
  return {
    id: document.id, filename: document.filename, reviewState, number: document.invoiceNumber,
    vendor: document.vendor?.name ?? lines[0]?.vendor.name ?? null,
    date: lines[0]?.invoiceDate ?? expense?.invoiceDate ?? null,
    // Food lines only, so it can be less than the printed invoice total.
    foodCents: expense ? expense.amountCents : food.length ? food.reduce((sum, line) => sum + line.amountCents, 0) : null,
    accounting: expense ? expense.invoiceLineRevision === document.lineRevision ? "Confirmed" : "Reconfirmation needed"
      : food.length ? "Not confirmed" : ["COMPLETE", "READY"].includes(reviewState) ? "No food lines" : null,
    progress: reviewState === "COMPLETE" ? null
      : document.candidateLineCount ? `${document.reviewedCandidateCount} of ${document.candidateLineCount} lines done`
      : lines.length ? `${lines.length} ${lines.length === 1 ? "line" : "lines"} saved` : "No lines read yet",
  };
}
export type InboxRow = ReturnType<typeof inboxRow>;
