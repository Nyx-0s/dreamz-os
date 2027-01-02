-- Phase 3B: Additive Meta Lead Ads attribution, durable webhook receipts, jobs/DLQ, and verified ad spend
CREATE TYPE "MetaLeadEventStatus" AS ENUM ('RECEIVED', 'QUEUED', 'PROCESSING', 'IMPORTED', 'DUPLICATE', 'FAILED', 'REQUIRES_REVIEW');

ALTER TABLE "Lead"
  ADD COLUMN IF NOT EXISTS "metaLeadId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaPageId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaFormId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaCampaignId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaAdSetId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaAdId" TEXT,
  ADD COLUMN IF NOT EXISTS "metaCreatedTime" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "metaRawFields" JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS "Lead_metaLeadId_key" ON "Lead"("metaLeadId");
CREATE INDEX IF NOT EXISTS "Lead_metaCampaignId_createdAt_idx" ON "Lead"("metaCampaignId", "createdAt");
CREATE INDEX IF NOT EXISTS "Lead_metaAdSetId_createdAt_idx" ON "Lead"("metaAdSetId", "createdAt");
CREATE INDEX IF NOT EXISTS "Lead_metaAdId_createdAt_idx" ON "Lead"("metaAdId", "createdAt");
CREATE INDEX IF NOT EXISTS "Lead_metaFormId_createdAt_idx" ON "Lead"("metaFormId", "createdAt");
CREATE INDEX IF NOT EXISTS "Lead_metaPageId_createdAt_idx" ON "Lead"("metaPageId", "createdAt");

CREATE TABLE IF NOT EXISTS "MetaLeadWebhookReceipt" (
  "id" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "platformLeadId" TEXT NOT NULL,
  "pageId" TEXT NOT NULL,
  "formId" TEXT,
  "adId" TEXT,
  "adsetId" TEXT,
  "campaignId" TEXT,
  "eventCreatedTime" TIMESTAMP(3),
  "signatureValid" BOOLEAN NOT NULL DEFAULT true,
  "status" "MetaLeadEventStatus" NOT NULL DEFAULT 'RECEIVED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "nextRetryAt" TIMESTAMP(3),
  "deadLetteredAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "redactedPayload" JSONB NOT NULL,
  "graphResponseRedacted" JSONB,
  "leadId" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "queuedAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "processedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MetaLeadWebhookReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MetaLeadWebhookReceipt_dedupeKey_key" ON "MetaLeadWebhookReceipt"("dedupeKey");
CREATE INDEX IF NOT EXISTS "MetaLeadWebhookReceipt_status_nextRetryAt_idx" ON "MetaLeadWebhookReceipt"("status", "nextRetryAt");
CREATE INDEX IF NOT EXISTS "MetaLeadWebhookReceipt_platformLeadId_idx" ON "MetaLeadWebhookReceipt"("platformLeadId");
CREATE INDEX IF NOT EXISTS "MetaLeadWebhookReceipt_pageId_receivedAt_idx" ON "MetaLeadWebhookReceipt"("pageId", "receivedAt");
CREATE INDEX IF NOT EXISTS "MetaLeadWebhookReceipt_deadLetteredAt_idx" ON "MetaLeadWebhookReceipt"("deadLetteredAt");

ALTER TABLE "MetaLeadWebhookReceipt"
  ADD CONSTRAINT "MetaLeadWebhookReceipt_leadId_fkey"
  FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "MetaLeadJob" (
  "id" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" "MetaLeadEventStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMP(3),
  "workerId" TEXT,
  "lastErrorCode" TEXT,
  "lastErrorMessage" TEXT,
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MetaLeadJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MetaLeadJob_idempotencyKey_key" ON "MetaLeadJob"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "MetaLeadJob_status_availableAt_idx" ON "MetaLeadJob"("status", "availableAt");
CREATE INDEX IF NOT EXISTS "MetaLeadJob_receiptId_idx" ON "MetaLeadJob"("receiptId");

ALTER TABLE "MetaLeadJob"
  ADD CONSTRAINT "MetaLeadJob_receiptId_fkey"
  FOREIGN KEY ("receiptId") REFERENCES "MetaLeadWebhookReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "MetaAdSpendRecord" (
  "id" TEXT NOT NULL,
  "adAccountId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL DEFAULT '',
  "adsetId" TEXT NOT NULL DEFAULT '',
  "adId" TEXT NOT NULL DEFAULT '',
  "date" TIMESTAMP(3) NOT NULL,
  "spendAmount" DOUBLE PRECISION NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "source" TEXT NOT NULL DEFAULT 'META_API',
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MetaAdSpendRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MetaAdSpendRecord_adAccountId_campaignId_adsetId_adId_date_key" ON "MetaAdSpendRecord"("adAccountId", "campaignId", "adsetId", "adId", "date");
CREATE INDEX IF NOT EXISTS "MetaAdSpendRecord_adAccountId_date_idx" ON "MetaAdSpendRecord"("adAccountId", "date");
CREATE INDEX IF NOT EXISTS "MetaAdSpendRecord_campaignId_date_idx" ON "MetaAdSpendRecord"("campaignId", "date");