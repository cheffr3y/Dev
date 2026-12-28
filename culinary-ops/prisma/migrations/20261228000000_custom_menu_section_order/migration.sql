-- The chef's own section order for a Custom Menu (move up / move down).
-- Additive; empty means the standard course order.
ALTER TABLE "CustomMenu" ADD COLUMN "sectionOrder" TEXT[] DEFAULT ARRAY[]::TEXT[];
