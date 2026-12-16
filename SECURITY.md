# Dreamz OS — Security

## Principles
- Server-side enforcement for auth, RBAC, and data scoping.
- Least privilege, deny by default.
- Audit everything sensitive.
- No real company data in development.

## Implemented / planned controls
- **Authentication:** NextAuth credentials, bcrypt password hashes, JWT session strategy, secure cookies in production.
- **RBAC:** Role + permission model (`resource.action`) enforced in service/API layer. Department/ownership scoping for counsellor/employee self-service.
- **Sensitive data:** Passport/ID/financial/student/HR data classified sensitive. Passport/ID numbers encrypted at application layer (AES-256-GCM, key from env `DATA_ENCRYPTION_KEY`). Masked by default in API/UI.
- **Documents:** Private storage, DB metadata, pre-signed/authorized download route, document access logs.
- **Validation:** Zod schema validation on API inputs.
- **Audit logging:** Append-only `AuditLog` for logins, CRUD, stage changes, permission changes, document access, payment/payroll actions.
- **Backups:** PostgreSQL automated backups + restore drill required before production. Docker volume for dev only.
- **Secrets:** `.env` not committed; `.env.example` provided.
- **Integrations:** Webhook signature verification, idempotency keys, outbox retries/DLQ (as adapters are implemented).
- **Transport:** HTTPS required in production.

## Sensitive fields
- Person: passportNumber, nationalIdNumber, dob (as needed), contact details.
- HR: bank details, salary/payroll amounts, personal documents.
- Finance: payment references, amounts.
- Documents: passports, IDs, offers, contracts, HR docs.

## Operational requirements before go-live
- Rotate all secrets / set strong `NEXTAUTH_SECRET` and `DATA_ENCRYPTION_KEY`.
- Enable MFA/SSO for admins (future enhancement).
- Run dependency audit (`npm audit`) and fix highs/criticals.
- Pen/security review of RBAC and document access.
- Configure encrypted backups + restore test.
- Legal review for data retention/privacy.

## Known gaps (current)
- Foundation just starting; not all controls wired yet.
- No production SSO/MFA yet.
- Local disk storage in dev (not hardened).
- Dora/WhatsApp/Sheets/Drive adapters are stubs pending credentials.

## API Security Coverage Matrix (audited 2026-12-12)
Legend: AUTH=permission/auth guard present, OWN=ownership/record-access scope present where applicable, AUDIT=auditLog on mutations, ZOD=input validation.

| Route | Auth | Ownership/Scope | Audit | Notes / Risk |
|---|---:|---:|---:|---|
| /api/auth/[...nextauth] | N/A | N/A | N/A | NextAuth handler |
| /api/leads (GET/POST) | Yes | Yes (GET scoped, POST sets owner) | Yes | Fixed OR-filter scope overwrite |
| /api/leads/[id] (GET/PATCH/DELETE) | Yes | Yes | Yes | IDOR guard added on GET |
| /api/leads/[id]/convert | Yes | Yes | Yes | Transaction + ownership |
| /api/cases (GET/POST) | Yes | Yes (GET scoped) | Yes | |
| /api/cases/[id] (GET/PATCH) | Yes | Yes | Yes | IDOR guard added on GET |
| /api/cases/[id]/stage | Yes | Yes | Yes | Transactional stage history |
| /api/cases/[id]/checklist,milestones | Yes | Yes | Yes | Case ownership checked |
| /api/appointments (GET/POST) | Yes | Partial | Yes | POST checks case ownership; GET scoped for non-managers |
| /api/interactions (GET/POST) | Yes | Yes | Yes | GET scoped; POST checks lead/case ownership |
| /api/tasks (GET/POST), /tasks/[id] | Yes | Yes | Yes | Scoped list; mutation ownership checks |
| /api/people, /people/duplicates, /people/merge | Yes | Partial | Merge/POST yes | People shared records; merge manager-only; GETs permission-gated but not owner-scoped |
| /api/pipelines | Yes | No (config) | Yes | Config endpoint; permission-gated |
| /api/documents (GET) | Yes | Partial | No | Permission-gated; non-manager scoped to uploaded-by/self or linked case ownership/unassigned case links |
| /api/documents/upload | Yes | Partial | Yes | Validates MIME/size; checks linked case/person existence+case ownership; private storage |
| /api/documents/[id]/download | Yes | Partial | Yes | Sensitive-role check + access log; linked-case ownership enforced when case-linked |
| /api/immigration/* | Yes | Yes | Yes | Checklist/milestone [id] now case-ownership checked |
| /api/mbbs/*, /api/education/* | Yes | Yes on case routes | Partial | Offer routes fixed for ownership+audit; preference/application POSTs missing audit |
| /api/academy/* | Yes | No (operational) | Yes | Permission-gated; no dept ownership scope |
| /api/finance/* | Yes | No (role-based) | Most | Permission-gated finance.*; no owner/dept scope; receipt/report read-only |
| /api/hrms/* | Yes | No (role-based) | Most | Permission-gated hrms.*; no self-scope/manager scope on reads |
| /api/foundation/* | Yes | No | Yes | Permission-gated; configurable workflows |
| /api/reports | Yes | No | No | Aggregated; permission-gated; needs role/department scoping |
| /api/users | Yes | Manager/Admin only | Yes (read audit) | Restricted to settings/admin + manager role; no self-service directory exposure |

## High-risk gaps remaining (not complete)
- Department/org-unit scoping not enforced across all modules (currently owner-scope for CRM/case-linked records; HRMS/Finance/Docs/Reports need role+department rules).
- No per-mutation RBAC/API integration tests against real handlers/DB (only static guardrail + unit tests) for every route.
- Documents list/download still need full department scope and sensitive-metadata review.
- Finance/HRMS endpoints lack fine-grained record-scope in many routes (acceptable only for manager roles; must be explicit).
- Users endpoint was hardened to admin/manager+settings; still needs dedicated assignment-safe scoped endpoint and tests.
- Sensitive-field masking/encryption not applied consistently across all read responses.
- Rate limiting added in-memory for auth/meta webhook (baseline); production needs shared store (Redis/Upstash) and broader endpoint coverage.
- Meta webhook signature verification fixed to fail-closed (explicit non-prod unsigned opt-in only); DB-enforced idempotency added via `Lead.externalRef` unique + P2002 handling (migration added).
- Backup-restore drill not automated on host.

## 2026-12-16 - Phase 3 fortress hardening (additive)
- **Sensitive-field minimization:** GET /api/hrms/employees now returns selected fields only; salary/bank masked fields exposed only to HR manager/admin scope (no ankAccountEnc). GET /api/people excludes encrypted identifiers (returns masked only).
- **Dashboard finance masking:** collections metric hidden as Restricted for non-finance/non-manager sessions.
- **Security headers (next.config.js):** X-Content-Type-Options, Referrer-Policy, X-Frame-Options=SAMEORIGIN, Permissions-Policy (camera/mic off, geolocation self), X-DNS-Prefetch-Control. CSP/HSTS deferred for compatibility/HTTPS proxy verification.
- **Still open (critical/high):** full department/org record-scope across all HRMS/Finance/Reports/Docs/People mutations, per-route DB-backed authz tests, shared Redis rate limit deployed in prod, CSRF review, file AV scanning, backup restore drill on host, migration 20261216090000_lead_external_ref_unique apply after backup+duplicate check.
