-- Lead sheets: Excel/CSV uploads whose rows become CRM leads, with per-person access grants.
-- Additive only.

ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "sheetId" TEXT;

CREATE TABLE IF NOT EXISTS "LeadSheet" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "fileName" TEXT,
  "columns" JSONB NOT NULL,
  "rowCount" INTEGER NOT NULL DEFAULT 0,
  "leadsCreated" INTEGER NOT NULL DEFAULT 0,
  "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMP(3),
  CONSTRAINT "LeadSheet_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LeadSheetRow" (
  "id" TEXT NOT NULL,
  "sheetId" TEXT NOT NULL,
  "rowIndex" INTEGER NOT NULL,
  "data" JSONB NOT NULL,
  "leadId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadSheetRow_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LeadSheetAccess" (
  "id" TEXT NOT NULL,
  "sheetId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "grantedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadSheetAccess_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Lead_sheetId_idx" ON "Lead"("sheetId");
CREATE INDEX IF NOT EXISTS "LeadSheet_createdAt_idx" ON "LeadSheet"("createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSheetRow_sheetId_rowIndex_key" ON "LeadSheetRow"("sheetId", "rowIndex");
CREATE INDEX IF NOT EXISTS "LeadSheetRow_sheetId_idx" ON "LeadSheetRow"("sheetId");
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSheetRow_leadId_key" ON "LeadSheetRow"("leadId");
CREATE UNIQUE INDEX IF NOT EXISTS "LeadSheetAccess_sheetId_userId_key" ON "LeadSheetAccess"("sheetId", "userId");
CREATE INDEX IF NOT EXISTS "LeadSheetAccess_userId_idx" ON "LeadSheetAccess"("userId");

DO $$ BEGIN
  ALTER TABLE "Lead" ADD CONSTRAINT "Lead_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "LeadSheet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LeadSheet" ADD CONSTRAINT "LeadSheet_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LeadSheetRow" ADD CONSTRAINT "LeadSheetRow_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "LeadSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LeadSheetRow" ADD CONSTRAINT "LeadSheetRow_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LeadSheetAccess" ADD CONSTRAINT "LeadSheetAccess_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "LeadSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LeadSheetAccess" ADD CONSTRAINT "LeadSheetAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LeadSheetAccess" ADD CONSTRAINT "LeadSheetAccess_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
