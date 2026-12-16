# Dreamz OS AI Architecture (Foundation)

## Goal
Add a modular AI intelligence layer to Dreamz OS without replacing existing CRM/HRMS/finance workflows. First capability: **Lead Intelligence** (deterministic baseline, ML-ready).

## Principles
- **No direct unrestricted DB access for AI services.** AI receives only permission-scoped, minimal data from Dreamz OS server-side APIs/services.
- **RBAC enforced by Dreamz OS.** User identity/permissions are resolved in Dreamz OS; AI endpoints require `crm.*` (or stricter) and apply ownership scope.
- **Auditability.** Every AI scoring request logs an audit event (`AI_LEAD_SCORE` / `AI_LEAD_SCORE_BATCH`) with model name/version and summary outcome.
- **Human approval for consequential actions.** AI returns recommendations only; it does not auto-change lead status, ownership, finance, or external communications.
- **Additive integration.** Existing routes/UI remain intact.

## Module layout
```
src/modules/ai/
  schemas/      Zod request/response schemas
  security/     permission-scoped data selection helpers
  services/     deterministic/ML scoring services
  providers/    (future) external model/inference providers
src/app/api/ai/
  lead-intelligence/route.ts   permission-scoped scoring endpoint
ai-training/    offline dataset/training/evaluation workspace (separate from prod app)
```

## Current implemented foundation (baseline)
- `GET /api/ai/lead-intelligence?leadId=...` — scores one scoped lead.
- `GET /api/ai/lead-intelligence?vertical=&limit=&includeConverted=` — scores scoped leads and returns source-quality summary.
- Service: `scoreLeadDeterministic()` (`dreamz-lead-baseline`, versioned).
- Data scope: `leadScopeForUser()` reuses existing ownership rules (`ownedWhere` / manager role).
- Validation: Zod schema.
- Audit: `auditLog()` records model/version and score metadata.

## Data flow
1. Authenticated user calls Dreamz OS AI endpoint.
2. Dreamz OS validates session + permission (`crm.*`) and request schema.
3. Dreamz OS loads only scoped lead records/features (no raw DB access exposed externally).
4. Scoring service computes score/probability/priority/recommendation.
5. Dreamz OS logs audit event and returns result.

## Future production AI service (separate)
- Dreamz OS AI Gateway (server-side) -> internal AI inference service (private network) with service token/mTLS.
- AI service exposes `/infer/lead-score`, `/infer/summary`, etc.; receives redacted feature payloads only.
- Model registry stores model name/version/metrics/artifact URI/rollout state.
- Batch jobs write `AIInsight` records (planned additive model) for dashboards.
- Kaggle TPU used only for offline training/evaluation; exported artifacts deployed to inference runtime.

## Security controls required before external AI calls
- Service-to-service auth (signed JWT/service token) + IP allowlist/private network.
- PII redaction/minimization (no passwords, passport/ID numbers, bank details, raw documents unless explicitly required and authorized).
- Request/response metadata audit, model version pinning, timeout/retry/circuit breaker.
- No autonomous destructive/consequential actions; human confirmation for outreach/status/finance effects.
