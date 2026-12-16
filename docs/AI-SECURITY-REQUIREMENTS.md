# AI Security Requirements (Dreamz OS)

## Non-negotiables
- AI must **never bypass** Dreamz OS auth/RBAC/ownership/department scope.
- AI must **never receive direct unrestricted DB credentials** or raw unrestricted table access.
- AI outputs are advisory; consequential actions require human approval and existing RBAC checks.
- No secrets/PII leakage to logs, prompts, training datasets, or third-party services without authorization.

## Data classification & minimization
- **Never export/use for training:** passwords/password hashes, auth secrets, tokens, passport numbers, national IDs, bank accounts, full document binaries, unnecessary contact data.
- **Sensitive (mask/redact):** phone/email/name/address/DOB when not required; use IDs/pseudonyms and coarse features where possible.
- **Allowed for Lead Intelligence baseline (scoped):** lead status/vertical/source/campaign, timestamps, interaction/task/case counts/recency, non-sensitive service interest, owner role/org context.

## Access control
- AI endpoints require authenticated session and explicit permission (`crm.*` for lead intelligence).
- Record access uses existing owner/manager scope helpers; no "list all" without scope.
- Service-to-service calls require short-lived signed token/mTLS and allowlisted source.
- Separate model-serving identity from user identity; propagate user context for authorization decisions in Dreamz OS.

## Audit & traceability
- Log AI requests: actor, action, entity, model name/version, timestamp, feature scope summary.
- Log model artifact/version used for predictions.
- Store training dataset manifest (source query/version, date window, redaction rules, row counts) without raw sensitive rows.

## Webhook / ingestion security
- Meta webhook signature verification must fail closed unless explicit non-prod opt-in (`META_ALLOW_UNSIGNED_WEBHOOK=true`, not production).
- Webhook idempotency enforced by DB unique key (`Lead.externalRef`) plus duplicate handling.
- Rate limit auth and webhook endpoints.

## Model risk controls
- Baseline deterministic rules before ML.
- Evaluate on temporal holdout; report precision/recall/calibration and bias by source/vertical.
- No production deployment without measured baseline comparison and rollback plan.
- Versioned models with canary/rollback.

## Operational controls
- Rate limiting, timeouts, retries with backoff, circuit breakers.
- Encryption in transit; encrypted storage for any exported datasets/artifacts.
- Backup/restore and incident response runbooks before production AI actions.
- Periodic RBAC/security tests including AI endpoints.
