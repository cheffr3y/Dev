import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { dollarsToCents, operatingDate } from "../accounting/operating-calendar";
import { businessDate } from "../prep/prep-dates";

/** What the review screen shows above the lines. Optional, so a page opened before an update can still save. */
export const confirmedDetails = {
  vendorId: z.string().min(1).max(150).nullable().optional(),
  invoiceNumber: z.string().trim().max(120).nullable().optional(),
  invoiceDate: operatingDate.nullable().optional(),
  invoiceTotal: z.string().trim().max(30).nullable().optional(),
};
type Confirmed = { [Key in keyof typeof confirmedDetails]?: z.infer<(typeof confirmedDetails)[Key]> };

/**
 * Record what a manager confirmed. A blank leaves the recorded value alone, so an old draft can't erase it.
 * Finishing needs a supplier: saved lines already carry one, so it's copied onto the invoice; an invoice whose
 * lines are all ignored has none, and needs the one chosen on the review screen.
 * Confirmed food spending is held under supplier + number to catch a second upload, so the number may only change
 * where that spending is saved again with it (`resavesSpending`).
 */
export async function recordInvoiceDetails(tx: Prisma.TransactionClient, id: string, confirmed: Confirmed, { finishing, resavesSpending }: { finishing: boolean; resavesSpending: boolean }) {
  const document = await tx.invoiceDocument.findUniqueOrThrow({ where: { id }, select: { vendorId: true, invoiceNumber: true, foodExpense: { select: { voided: true } }, purchaseLines: { where: { voided: false }, take: 1, select: { vendorId: true } } } });
  let vendorId = document.vendorId;
  if (!vendorId && finishing) {
    vendorId = document.purchaseLines[0]?.vendorId ?? confirmed.vendorId ?? null;
    if (!vendorId || !await tx.vendor.findUnique({ where: { id: vendorId }, select: { id: true } })) throw new Error("Choose the supplier before finishing this invoice.");
  }
  if (!resavesSpending && confirmed.invoiceNumber && confirmed.invoiceNumber !== document.invoiceNumber && document.foodExpense?.voided === false)
    throw new Error("Food spending is already confirmed under this invoice's number. To change the number, resolve every line and approve them again.");
  const total = dollarsToCents(confirmed.invoiceTotal ?? "", true);
  await tx.invoiceDocument.update({ where: { id }, data: { vendorId,
    ...(confirmed.invoiceNumber ? { invoiceNumber: confirmed.invoiceNumber } : {}),
    ...(confirmed.invoiceDate ? { invoiceDate: businessDate(confirmed.invoiceDate) } : {}),
    ...(total == null ? {} : { invoiceTotalCents: total }) } });
}
