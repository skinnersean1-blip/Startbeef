-- Run in the Turso console BEFORE deploying the beef clock / time counter-offer change.
-- Existing beefs keep the old 24-hour clock.
ALTER TABLE "Beef" ADD COLUMN "durationHours" INTEGER NOT NULL DEFAULT 24;
ALTER TABLE "BeefOffer" ADD COLUMN "isAnon" BOOLEAN NOT NULL DEFAULT false;
