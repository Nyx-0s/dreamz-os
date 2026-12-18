-- Additive: Meta/Google lead intake log, AI qualification call requests, and AI result fields on Lead.
-- Existing leads keep defaults (aiQualified = false) and nothing else changes.
ALTER TABLE "Lead"
  ADD COLUMN "aiQualified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "aiIntent" TEXT,
  ADD COLUMN "aiSummary" TEXT,
  ADD COLUMN "aiRequirements" TEXT,
  ADD COLUMN "aiCallStatus" TEXT,
  ADD COLUMN "aiUpdatedAt" TIMESTAMP(3);

CREATE INDEX "Lead_aiQualified_idx" ON "Lead"("aiQualified");

CREATE TABLE "LeadIntakeEvent" (
  "id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "detail" TEXT,
  "leadId" TEXT,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadIntakeEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LeadIntakeEvent_provider_externalId_key" ON "LeadIntakeEvent"("provider", "externalId");
CREATE INDEX "LeadIntakeEvent_createdAt_idx" ON "LeadIntakeEvent"("createdAt");
ALTER TABLE "LeadIntakeEvent" ADD CONSTRAINT "LeadIntakeEvent_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "AiCallRequest" (
  "id" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "provider" TEXT,
  "externalId" TEXT,
  "summary" TEXT,
  "requirements" TEXT,
  "intent" TEXT,
  "score" INTEGER,
  "qualified" BOOLEAN,
  "recordingUrl" TEXT,
  "transcript" TEXT,
  "durationSeconds" INTEGER,
  "error" TEXT,
  "autoQualify" BOOLEAN NOT NULL DEFAULT true,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiCallRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AiCallRequest_leadId_idx" ON "AiCallRequest"("leadId");
CREATE INDEX "AiCallRequest_status_idx" ON "AiCallRequest"("status");
CREATE INDEX "AiCallRequest_externalId_idx" ON "AiCallRequest"("externalId");
ALTER TABLE "AiCallRequest" ADD CONSTRAINT "AiCallRequest_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
