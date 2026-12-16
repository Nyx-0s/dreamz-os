-- Additive: enforce DB-level idempotency for webhook/import external refs.
-- Safe when externalRef is NULL for many rows (Postgres allows multiple NULLs in unique index).
DROP INDEX IF EXISTS "Lead_externalRef_idx";
CREATE UNIQUE INDEX IF NOT EXISTS "Lead_externalRef_key" ON "Lead"("externalRef");
