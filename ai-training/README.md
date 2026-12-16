# Dreamz OS AI Training Workspace (Offline)

This folder is **separate from production app runtime**. Use it for dataset prep, experiments, evaluation, and model artifact export.

## Rules
- Never export secrets, passwords, password hashes, tokens, passport/ID numbers, bank details, or raw private documents.
- Use only authorized data. Anonymize/pseudonymize person identifiers.
- Prefer aggregate/features over raw text. If text is used, redact PII.
- Keep dataset manifests and model metrics versioned.

## Structure
- `data/` — local-only extracted datasets (gitignored in real use; do not commit sensitive data)
- `features/` — feature engineering scripts/notebooks
- `pipelines/` — training/evaluation pipelines
- `models/` — exported model artifacts/metrics (small metadata only in git)

## Lead Intelligence baseline dataset (proposed)
- Grain: one row per lead snapshot.
- Label candidates: `converted` (status CONVERTED), `lost`, `unresolved`.
- Features: vertical, source, campaign, age_days, days_since_last_interaction, interaction_count, overdue_tasks, has_active_case, followup_overdue, owner_load.
- Split: temporal (train older, test newer) to avoid leakage.

## Kaggle TPU v5e-8
- Suitable for JAX/Flax and some PyTorch/XLA/Transformers training.
- Use for offline experiments only; production inference runs in a separate controlled service.
- Export model artifact + `metrics.json` + `model-card.md` per version.

## Minimal evaluation checklist
- Data leakage check (no post-outcome fields).
- Class balance / missingness report.
- Baseline vs model comparison.
- Calibration and precision@k for top-priority leads.
- Slice metrics by vertical/source.
