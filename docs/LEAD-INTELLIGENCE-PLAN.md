# Lead Intelligence Plan (Dreamz OS)

## Objective
Provide actionable lead prioritization inside existing CRM: score, conversion probability, follow-up priority, source/campaign quality, and next-action recommendation.

## Phase 1 — Deterministic baseline (implemented foundation)
Use existing CRM data only; no external model dependency.

### Inputs (available now)
- Lead: status, vertical, interestedService, notes presence, createdAt/updatedAt, nextFollowUpAt, owner, source, campaign.
- Interactions: count/recency/type.
- Tasks: open/overdue/completion.
- Cases: active case presence/status.
- Outcomes/labels: `Lead.status` (`CONVERTED`, `LOST`, `ARCHIVED`, active statuses), `convertedAt`.

### Outputs
- `score` (0-100)
- `conversionProbability` (0-1, calibrated heuristic)
- `priority` (LOW/MEDIUM/HIGH)
- `recommendedNextAction`
- `reasons[]` (explainable)
- model metadata (`dreamz-lead-baseline`, versioned)

### API
- `GET /api/ai/lead-intelligence?leadId=...` (single, scoped)
- `GET /api/ai/lead-intelligence?limit=&vertical=&includeConverted=` (batch + source quality)

## Phase 2 — Data readiness for ML
Before training:
- Confirm authorized historical dataset scope.
- Define label: converted within N days / eventual conversion / lost.
- Build anonymized export (no PII/secrets).
- Minimum data quality checks: non-null IDs/timestamps, deduped leads, outcome distribution, leakage checks.
- Temporal split (train older, validate/test newer).

## Phase 3 — ML model (only if sufficient clean data)
- Start with tabular baseline (logistic regression / gradient boosting) for conversion probability.
- Features: source/campaign, vertical, response time, interaction counts, follow-up SLA, task overdue count, owner load, case progression.
- Evaluate: AUC/PR-AUC, calibration, precision@k for follow-up lists, stability by vertical/source.
- Register model version + metrics; deploy behind same API contract.

## Phase 4 — Product integration
- Dashboard/report widgets: top priority leads, stale high-value leads, source/campaign quality.
- Human-in-loop actions: "create follow-up task", "mark contacted" suggestions; no auto-send.
- Feedback loop: capture whether recommendation accepted and outcome.

## Kaggle TPU v5e-8 (offline only)
- Use for experiments on text/embedding models or larger tabular/deep models when justified.
- Not required for baseline tabular scoring.
- Export versioned artifacts; run inference in separate controlled service, not on Kaggle.
