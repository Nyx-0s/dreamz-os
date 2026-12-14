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
| /api/documents (GET) | Yes | No | No | Permission-gated; no owner/department scope yet |
| /api/documents/upload | Yes | Partial | Yes | Validates MIME/size; checks linked case/person existence+case ownership; private storage |
| /api/documents/[id]/download | Yes | Partial | Yes | Sensitive-role check + access log; no case-owner scope |
| /api/immigration/* | Yes | Yes | Yes | Checklist/milestone [id] now case-ownership checked |
| /api/mbbs/*, /api/education/* | Yes | Yes on case routes | Partial | Offer routes fixed for ownership+audit; preference/application POSTs missing audit |
| /api/academy/* | Yes | No (operational) | Yes | Permission-gated; no dept ownership scope |
| /api/finance/* | Yes | No (role-based) | Most | Permission-gated finance.*; no owner/dept scope; receipt/report read-only |
| /api/hrms/* | Yes | No (role-based) | Most | Permission-gated hrms.*; no self-scope/manager scope on reads |
| /api/foundation/* | Yes | No | Yes | Permission-gated; configurable workflows |
| /api/reports | Yes | No | No | Aggregated; permission-gated |
| /api/users | Yes | No | No | Needs strict admin-only + tests |

## High-risk gaps remaining (not complete)
- Department/org-unit scoping not enforced across all modules (currently owner-scope for CRM/case-linked records; HRMS/Finance/Docs/Reports need role+department rules).
- No per-mutation RBAC/API integration tests against real handlers/DB (only static guardrail + unit tests).
- Documents list/download not scoped to linked case ownership/department.
- Finance/HRMS endpoints lack fine-grained record-scope (acceptable only for manager roles; must be explicit).
- Users endpoint needs admin-only hardening and audit.
- Sensitive-field masking/encryption not applied consistently across all read responses.
- Rate limiting/auth hardening/backup-restore drill not implemented.
