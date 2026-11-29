-- Roadmap 4.4 (Jeff, 2026-11-29): Events become calendar entries linked to a Banquet or Custom Menu.
ALTER TABLE "Event" ADD COLUMN "banquetId" TEXT;
ALTER TABLE "Event" ADD COLUMN "customMenuId" TEXT;
ALTER TABLE "Event" ADD CONSTRAINT "Event_banquetId_fkey" FOREIGN KEY ("banquetId") REFERENCES "Banquet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Event" ADD CONSTRAINT "Event_customMenuId_fkey" FOREIGN KEY ("customMenuId") REFERENCES "CustomMenu"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Event_banquetId_idx" ON "Event"("banquetId");
CREATE INDEX "Event_customMenuId_idx" ON "Event"("customMenuId");

-- Move each event's menu into a linked Custom Menu. Ids are derived from the event ("event-<id>"),
-- so this is safe to re-run. Quantities carry over exactly: an event line was planned servings in the
-- recipe's own yield unit, which is a Custom Menu "fixed total" in that unit. Nothing is deleted.
INSERT INTO "CustomMenu" ("id", "name", "date", "venueId", "guestCount", "status", "notes", "createdAt", "updatedAt")
SELECT 'event-' || e."id", e."name", e."date", e."venueId", e."guestCount",
  CASE e."status"::text WHEN 'CONFIRMED' THEN 'CONFIRMED' WHEN 'COMPLETED' THEN 'COMPLETE' WHEN 'CANCELLED' THEN 'ARCHIVED' ELSE 'DRAFT' END,
  'Moved from the event "' || e."name" || '" on 2026-11-29. The event now links here.',
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Event" e
WHERE EXISTS (SELECT 1 FROM "EventMenuItem" m WHERE m."eventId" = e."id")
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "CustomMenuItem" ("id", "customMenuId", "recipeId", "section", "menuDescription", "totalQty", "totalUnit", "sortOrder", "createdAt")
SELECT 'event-' || m."id", 'event-' || m."eventId", m."recipeId", 'Main', m."note", m."plannedServings", r."yieldUnit",
  (ROW_NUMBER() OVER (PARTITION BY m."eventId" ORDER BY r."name", m."id"))::int - 1, CURRENT_TIMESTAMP
FROM "EventMenuItem" m JOIN "Recipe" r ON r."id" = m."recipeId"
ON CONFLICT ("id") DO NOTHING;

UPDATE "Event" e SET "customMenuId" = 'event-' || e."id"
WHERE e."customMenuId" IS NULL AND e."banquetId" IS NULL AND EXISTS (SELECT 1 FROM "CustomMenu" c WHERE c."id" = 'event-' || e."id");
