-- Event proposals: the leadership decision pack for a proposed event (Jeff, 2026-12-01).
CREATE TABLE "EventProposal" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" TIMESTAMP(3),
    "venueId" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'draft',
    "customMenuId" TEXT,
    "eventId" TEXT,
    "plan" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EventProposal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EventProposal_date_idx" ON "EventProposal"("date");
CREATE INDEX "EventProposal_venueId_idx" ON "EventProposal"("venueId");
CREATE INDEX "EventProposal_customMenuId_idx" ON "EventProposal"("customMenuId");
CREATE INDEX "EventProposal_eventId_idx" ON "EventProposal"("eventId");
ALTER TABLE "EventProposal" ADD CONSTRAINT "EventProposal_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EventProposal" ADD CONSTRAINT "EventProposal_customMenuId_fkey" FOREIGN KEY ("customMenuId") REFERENCES "CustomMenu"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EventProposal" ADD CONSTRAINT "EventProposal_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;
