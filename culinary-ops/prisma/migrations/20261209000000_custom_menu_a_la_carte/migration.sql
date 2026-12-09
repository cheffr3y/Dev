-- Custom Menus can be a la carte: each dish carries its own menu price and an
-- optional forecast of plates sold. Additive; existing menus stay PER_GUEST
-- and existing lines are unchanged.
ALTER TABLE "CustomMenu" ADD COLUMN "style" TEXT NOT NULL DEFAULT 'PER_GUEST';
ALTER TABLE "CustomMenuItem" ADD COLUMN "menuPrice" DOUBLE PRECISION;
ALTER TABLE "CustomMenuItem" ADD COLUMN "expectedOrders" DOUBLE PRECISION;
