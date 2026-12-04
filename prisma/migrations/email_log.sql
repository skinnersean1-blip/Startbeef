-- Run in the Turso console BEFORE deploying the email delivery tracking change.
-- CreateTable
CREATE TABLE "EmailLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "resendId" TEXT,
    "to" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "relatedId" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "openedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailLog_resendId_key" ON "EmailLog"("resendId");

-- CreateIndex
CREATE INDEX "EmailLog_createdAt_idx" ON "EmailLog"("createdAt");

-- CreateIndex
CREATE INDEX "EmailLog_relatedId_idx" ON "EmailLog"("relatedId");

