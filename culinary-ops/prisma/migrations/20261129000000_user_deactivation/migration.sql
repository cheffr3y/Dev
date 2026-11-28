-- Deactivate people instead of deleting them, so their prep, production and
-- audit history stays attached. Additive only: existing users stay active.
ALTER TABLE "User" ADD COLUMN "deactivatedAt" TIMESTAMP(3);
