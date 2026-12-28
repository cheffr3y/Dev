import type { Prisma } from "@prisma/client";

/**
 * An invoice can't be finished without its supplier. Saved lines already carry one, so it's copied onto the
 * invoice; an invoice whose lines are all ignored has none, and needs the one chosen on the review screen.
 */
export async function recordInvoiceVendor(tx: Prisma.TransactionClient, id: string, chosen?: string | null) {
  const document = await tx.invoiceDocument.findUniqueOrThrow({ where: { id }, select: { vendorId: true, purchaseLines: { where: { voided: false }, take: 1, select: { vendorId: true } } } });
  if (document.vendorId) return;
  const vendorId = document.purchaseLines[0]?.vendorId ?? chosen;
  if (!vendorId || !await tx.vendor.findUnique({ where: { id: vendorId }, select: { id: true } })) throw new Error("Choose the supplier before finishing this invoice.");
  await tx.invoiceDocument.update({ where: { id }, data: { vendorId } });
}
