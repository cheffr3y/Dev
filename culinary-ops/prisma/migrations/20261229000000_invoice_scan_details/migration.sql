-- Invoice details read from the scan. The "scan" columns are guesses and are never used for accounting;
-- the invoice date and total are what a manager confirmed. Additive; existing invoices are left as they are.
ALTER TABLE "InvoiceDocument"
  ADD COLUMN "invoiceDate" TIMESTAMP(3),
  ADD COLUMN "invoiceTotalCents" INTEGER,
  ADD COLUMN "scanVendorId" TEXT,
  ADD COLUMN "scanDate" TIMESTAMP(3),
  ADD COLUMN "scanNumber" TEXT,
  ADD COLUMN "scanTotalCents" INTEGER;
