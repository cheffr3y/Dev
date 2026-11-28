-- Roadmap 3.9: indexes on columns the app filters and joins by (where-used, venue scoping,
-- vendor lookups, invoice price history). Additive only; no data changes.
CREATE INDEX IF NOT EXISTS "RecipeItem_itemId_idx" ON "RecipeItem"("itemId");
CREATE INDEX IF NOT EXISTS "Event_date_idx" ON "Event"("date");
CREATE INDEX IF NOT EXISTS "Event_venueId_idx" ON "Event"("venueId");
CREATE INDEX IF NOT EXISTS "Banquet_venueId_idx" ON "Banquet"("venueId");
CREATE INDEX IF NOT EXISTS "BanquetMenuItem_recipeId_idx" ON "BanquetMenuItem"("recipeId");
CREATE INDEX IF NOT EXISTS "MenuRolloutItem_recipeId_idx" ON "MenuRolloutItem"("recipeId");
CREATE INDEX IF NOT EXISTS "CustomMenuItem_recipeId_idx" ON "CustomMenuItem"("recipeId");
CREATE INDEX IF NOT EXISTS "InvoicePriceChange_invoiceDocumentId_idx" ON "InvoicePriceChange"("invoiceDocumentId");
CREATE INDEX IF NOT EXISTS "InvoiceDocument_vendorId_idx" ON "InvoiceDocument"("vendorId");
CREATE INDEX IF NOT EXISTS "Item_vendorId_idx" ON "Item"("vendorId");
