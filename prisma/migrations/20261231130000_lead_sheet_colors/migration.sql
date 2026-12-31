-- Lead sheets: cell colours copied from the linked Google Sheet (background + font colour per cell).
-- Additive only: nullable columns, existing sheets and rows are untouched.

ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "colorsSyncedAt" TIMESTAMP(3);
ALTER TABLE "LeadSheet" ADD COLUMN IF NOT EXISTS "colorsError" TEXT;
ALTER TABLE "LeadSheetRow" ADD COLUMN IF NOT EXISTS "format" JSONB;
