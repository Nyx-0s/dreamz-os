-- Lead sheets: optional live link to a Google Sheet (re-synced for new rows).
-- Additive only: every new column is nullable or has a default, so existing uploaded sheets are untouched.

ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "sourceType" TEXT NOT NULL DEFAULT 'UPLOAD';
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "sourceSheetId" TEXT;
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "sourceGid" TEXT;
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "sourceUrl" TEXT;
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "defaultVertical" TEXT NOT NULL DEFAULT 'AUTO';
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "lastSyncedAt" TIMESTAMP(3);
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "lastSyncAttemptAt" TIMESTAMP(3);
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "lastSyncError" TEXT;
