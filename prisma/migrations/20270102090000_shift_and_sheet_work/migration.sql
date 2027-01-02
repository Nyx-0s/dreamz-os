-- Per-employee shift start + calling work on lead-sheet rows.
-- Additive only: nullable columns / a column with a default, existing rows are untouched.

-- Optional per-employee shift start ("HH:MM" 24h IST). NULL = office default 09:00.
ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "shiftStart" TEXT;

-- Calling grid inside CRM: remark + call tracking on each sheet row.
ALTER TABLE "LeadSheetRow" ADD COLUMN IF NOT EXISTS "remark" TEXT;
ALTER TABLE "LeadSheetRow" ADD COLUMN IF NOT EXISTS "remarkAt" TIMESTAMP(3);
ALTER TABLE "LeadSheetRow" ADD COLUMN IF NOT EXISTS "remarkById" TEXT;
ALTER TABLE "LeadSheetRow" ADD COLUMN IF NOT EXISTS "calledAt" TIMESTAMP(3);
ALTER TABLE "LeadSheetRow" ADD COLUMN IF NOT EXISTS "callCount" INTEGER NOT NULL DEFAULT 0;
