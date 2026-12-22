-- Additive: digital signature records for legal documents.
CREATE TABLE "LegalSignature" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "documentTitle" TEXT NOT NULL,
    "registerItemId" TEXT,
    "fileId" TEXT,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "LegalSignature_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LegalSignature_userId_idx" ON "LegalSignature"("userId");
CREATE INDEX "LegalSignature_registerItemId_idx" ON "LegalSignature"("registerItemId");
CREATE INDEX "LegalSignature_fileId_idx" ON "LegalSignature"("fileId");
CREATE INDEX "LegalSignature_signedAt_idx" ON "LegalSignature"("signedAt");
