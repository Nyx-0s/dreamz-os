# Meta Lead Ads Failure Recovery & Dead-Letter Playbook

## Receipt & Job Lifecycle States
- `RECEIVED` — Webhook accepted (transient initial state)
- `QUEUED` — Persisted and waiting for worker execution
- `PROCESSING` — Locked by active worker attempt
- `IMPORTED` — Lead created exactly once in CRM
- `DUPLICATE` — Already existed by `metaLeadId` / `externalRef` / `dedupeKey`
- `FAILED` — Graph API or transient error; retried with exponential backoff (30s → 1m → 2m → 4m → DLQ up to 5 attempts)
- `REQUIRES_REVIEW` — Lead retrieved without phone number or email; never silently discarded

## Dead-Letter Queue (DLQ)
Non-retryable errors (`INVALID_TOKEN`, `EXPIRED_TOKEN`, `MISSING_PERMISSION`, `BUSINESS_VERIFICATION_PENDING`, `LEAD_FORM_INACCESSIBLE`) or jobs exceeding `maxAttempts` (`5`) are stamped with `deadLetteredAt`.

## Recovery Steps
1. Open `/settings/integrations/meta` and inspect `lastErrorCode` / `lastErrorMessage` (secrets and PII are redacted).
2. Fix the root cause (rotate token, grant permission, complete business verification, wait out rate limit).
3. Click **Retry** on the failed receipt (calls `POST /api/integrations/meta/receipts/:id/retry`, audited under `AuditLog.action = "RETRY"`).
4. Click **Process pending jobs** (or wait for the next cron run of `POST /api/integrations/meta/process`).
5. Confirm status transitions to `IMPORTED` or `DUPLICATE` (idempotency guarantees a second lead is never created).
