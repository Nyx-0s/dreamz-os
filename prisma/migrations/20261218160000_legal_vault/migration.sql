-- Additive: Legal & compliance vault (legal-document register + private file store with access log).
-- Creates three new tables only; no existing table or row is touched. Safe to deploy over live data.

CREATE TABLE "LegalFile" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "folderPath" TEXT,
  "mimeType" TEXT,
  "sizeBytes" INTEGER,
  "storageKey" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'UPLOAD',
  "driveFileId" TEXT,
  "driveModifiedAt" TIMESTAMP(3),
  "uploadedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LegalFile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LegalFile_driveFileId_key" ON "LegalFile"("driveFileId");
CREATE INDEX "LegalFile_folderPath_idx" ON "LegalFile"("folderPath");
CREATE INDEX "LegalFile_source_idx" ON "LegalFile"("source");

CREATE TABLE "LegalRegisterItem" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Other',
  "status" TEXT NOT NULL DEFAULT 'REQUIRED',
  "expiryDate" TIMESTAMP(3),
  "notes" TEXT,
  "sortOrder" INTEGER NOT NULL DEFAULT 100,
  "fileId" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LegalRegisterItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LegalRegisterItem_fileId_key" ON "LegalRegisterItem"("fileId");
CREATE INDEX "LegalRegisterItem_category_sortOrder_idx" ON "LegalRegisterItem"("category", "sortOrder");
ALTER TABLE "LegalRegisterItem" ADD CONSTRAINT "LegalRegisterItem_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "LegalFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "LegalFileAccessLog" (
  "id" TEXT NOT NULL,
  "fileId" TEXT NOT NULL,
  "userId" TEXT,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LegalFileAccessLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LegalFileAccessLog_fileId_createdAt_idx" ON "LegalFileAccessLog"("fileId", "createdAt");
ALTER TABLE "LegalFileAccessLog" ADD CONSTRAINT "LegalFileAccessLog_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "LegalFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Starter checklist: common legal / statutory documents for a registered business in India.
-- It is a starting point to edit in the CRM (mark not applicable, add your own). Fixed ids keep this idempotent.
INSERT INTO "LegalRegisterItem" ("id", "title", "category", "status", "sortOrder", "notes", "createdAt", "updatedAt") VALUES
  ('edfa34be-83bb-58f7-86fd-d105c56987d8', 'Power of Attorney — authorised signatory', 'Authority & representation', 'REQUIRED', 10, 'Specific PoA for bank, GST, registrations or court matters; notarised/registered as your advocate advises.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('bde574e1-a34d-5310-bdba-617e08848b44', 'Board resolution / authority letter — authorised signatory', 'Authority & representation', 'REQUIRED', 20, 'Names who may sign contracts, filings and bank instructions on behalf of the company.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('940d2c34-c627-5afe-a8d0-59da7a86443a', 'Certificate of Incorporation + MOA & AOA (or Partnership Deed / Proprietorship registration)', 'Incorporation', 'REQUIRED', 30, 'Whichever constitution document applies to Dreamz Power.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('a9febb61-99ee-5141-b22d-f45cb9d4ef18', 'List of directors / partners with DIN or DPIN', 'Incorporation', 'REQUIRED', 40, 'Current list, kept up to date after any change.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('3de08b13-d87e-5c70-9435-6c81520025c2', 'PAN — entity', 'Tax & registration', 'REQUIRED', 50, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('e613e753-4264-58e0-a472-f35a547b49bf', 'TAN', 'Tax & registration', 'REQUIRED', 60, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('e8c3ecd7-2d1b-5118-9a74-ca065b6e2513', 'GST registration certificate', 'Tax & registration', 'REQUIRED', 70, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('cb1051b7-e5cd-5c48-bada-0cda55b2a81d', 'Udyam (MSME) registration', 'Tax & registration', 'REQUIRED', 80, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('9fe34619-0e31-5b87-bfc4-cff1e4b56312', 'Trademark registration / application', 'Tax & registration', 'REQUIRED', 90, 'If a trademark exists or is applied for.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('355b1e42-3b12-54c6-8671-eb80f8c656bf', 'Import Export Code (IEC)', 'Tax & registration', 'REQUIRED', 100, 'Only if the business imports or exports.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('b4a98ea5-53a2-5f12-b82e-fa6f78f6db42', 'Registered office rent / lease agreement', 'Office & premises', 'REQUIRED', 110, 'Signed/registered copy for the Rohtak office.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('752edf53-e589-5fa1-a0c8-ee96ef59f835', 'Trade licence / fire NOC', 'Office & premises', 'REQUIRED', 120, 'As applicable to the premises.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('2dafe43e-470f-5dad-962d-27a0abe75c20', 'Shops & Establishment registration (Haryana)', 'Labour & statutory', 'REQUIRED', 130, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('40630e16-5e90-5e1a-9055-8f38966158d9', 'EPF registration + latest challan', 'Labour & statutory', 'REQUIRED', 140, 'Required from 20 or more employees.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('a829a970-c6ac-5d64-ae73-ab1051216b1e', 'ESI registration', 'Labour & statutory', 'REQUIRED', 150, 'Required from 10 or more employees.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('5dbd0b1e-3e0b-5549-9537-09a124f40747', 'Professional Tax registration', 'Labour & statutory', 'REQUIRED', 160, 'As applicable in Haryana.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('f0bf2397-0b08-5efe-9795-5054eb140c4e', 'POSH policy + Internal Committee constitution', 'Labour & statutory', 'REQUIRED', 170, 'Required for workplaces with 10 or more employees.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('78d9a9c0-3e8f-52c0-9c28-33578da94adf', 'Bank account resolution + authorised signatories', 'Banking', 'REQUIRED', 180, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
