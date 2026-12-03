-- Run in the Turso console BEFORE deploying the email-invite change.
ALTER TABLE "Invitation" ADD COLUMN "sentToEmail" TEXT;
ALTER TABLE "Invitation" ADD COLUMN "sentAt" DATETIME;
