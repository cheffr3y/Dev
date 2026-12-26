-- Custom Menus can be a ticketed dinner (style TICKETED): each dish is
-- INCLUDED with the ticket, a CHOICE (guest picks one per section) or a
-- prepaid EXTRA. Additive; other menu styles ignore the column.
ALTER TABLE "CustomMenuItem" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'INCLUDED';
