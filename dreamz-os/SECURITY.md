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
| /api/finance/* | Yes | Yes (role-based, 2026-12-17) | Most | Permission-gated finance.* for all; **finalizing actions (payment RECEIVED/REFUNDED/FAILED, reconciliation) require `isFinanceApprover` = Super Admin / MD / CEO**. Finance Manager can only record PENDING requests. Receipt/report read-only. |
| /api/hrms/* | Yes | Yes (self/team/org, 2026-12-17) | Most | Permission-gated hrms.*; reads and attendance/leave/doc/payslip/balance access use `scopedEmployeeIds`/`canManageEmployee` (HR admins = all; Team Leader = self + team/department; others = self). Payroll approval (PROCESSED/PAID), payroll payments and employee PATCH are further restricted. |
| /api/foundation/* | Yes | No | Yes | Permission-gated; configurable workflows |
| /api/reports | Yes | Yes (2026-12-17) | No | Permission-gated (`reports.*`); org-wide managers see org totals, staff/Team Leaders see only own/team scope; `finance` and `hr` sections return `{restricted:true}` without the matching permission/approver role; productivity list is own-row only for non-managers. |
| /api/users | Yes | Manager/Admin only | Yes (read audit) | Restricted to settings/admin + manager role; no self-service directory exposure |
| /api/admin/users, /api/admin/users/[id], .../reset-password | Yes | Admin roles (Super Admin / MD / CEO) or a direct `admin.*` grantee | Yes | 2026-12-18: **Super Admin is strictly above MD/CEO** — only a Super Admin may grant/revoke `admin.*` or `*`, assign/remove the Super Admin role, or edit/reset another Super Admin account (`canManageUser` / `canGrantPermission` / `canAssignRole`). Per-user permission grants (`permissions: [...]`) are validated against DB `Permission` rows and audited (`UPDATE_USER_ACCESS`); role bundles are untouched. Roles validated against DB rows (never trusted from client); approved department list enforced; self-deactivation / self-role-removal blocked; directory never selects `passwordHash`; temp passwords returned once, never audited or stored in plaintext. When no email is typed the address is derived from the person's name (`firstname.lastname@dreams.local`). |
| /api/admin/roles | Yes | Admin roles only | No (read) | Read-only visibility of approved roles + permission bundles; flags roles not yet provisioned by `roles:sync`. |
| /api/account/password | Yes | Self only | Yes | 2026-12-17. CSRF same-origin guard, rate-limited, bcrypt-verifies current password, enforces password policy (min 12, upper/lower/digit/symbol), stores bcrypt cost 12, clears `mustChangePassword`, sets `passwordChangedAt`. |
| /api/audit-logs | Yes | Admin roles or HR Manager | No (read) | 2026-12-17: tightened from manager+settings/reports to `isAdminRole` (Super Admin/MD/CEO) or HR Manager; Finance Manager/Employee/Team Leader get 403. |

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

## 2026-12-17 - Access hardening: finance approval, HRMS/CRM scoping, secure onboarding (additive)

**Per-user permissions (2026-12-18):** `UserPermission(userId, permissionId, grantedById, createdAt)` adds direct grants on top of role bundles. `getUserWithAccess()` returns role permissions ∪ direct grants and the session JWT re-reads them on every `getServerSession` call, so a grant/revoke takes effect on the next request and a deactivated account loses all roles/permissions immediately. Direct grants can never grant financial approval (`isFinanceApprover` stays role-based: MD / CEO / Super Admin) and never promote someone to the Super Admin dashboard (`resolveView` in `src/lib/dashboard-view.ts` is role-based; Super Admin is checked first).

**Employee email policy (2026-12-18):** logins are `firstname.lastname@dreams.local` (`src/lib/employee-email.ts`); `npm run users:name-emails` converts legacy role-style addresses in place (dry-run by default with `--dry-run` first).

**Single source of truth for org roles/permissions:** `src/lib/org.ts` — 12 departments and 8 approved roles (`Super Admin, MD, CEO, HR Manager, Operations Manager, Team Leader, Employee, Finance Manager`). Legacy DB roles (Counsellor, Finance, Faculty, Front Desk, Department Head) are preserved; `npm run roles:sync` only adds missing permissions/grants and never removes anything.

**Forced password change (schema migration `20261217120000_user_password_policy`)**
- `User.mustChangePassword` (default `false`) and `User.passwordChangedAt`; existing users are unaffected.
- `requireUser()` throws `PASSWORD_CHANGE_REQUIRED` while the flag is set; `handleApiError` maps it to `403 { code: 'PASSWORD_CHANGE_REQUIRED' }` for every API route that uses `requireUser`/`requirePermission`. Tested with a Super Admin + `*` session — still blocked.
- The `(app)` layout re-checks the DB on each request and redirects to `/change-password`; the flag is cleared only by `POST /api/account/password` after verifying the current password and the new-password policy (`src/lib/password.ts`: min 12 chars, upper, lower, digit, symbol).
- `src/lib/auth.ts` carries `mustChangePassword` in JWT/session and rejects inactive/soft-deleted users at sign-in/session refresh. Cookies stay secure in production. Login page only pre-fills dev credentials when `NODE_ENV === 'development'`.

**Onboarding & admin user management**
- `POST /api/admin/users`: admin roles only; generates a random temp password (`crypto.randomInt`), stores bcrypt cost 12 only, sets `mustChangePassword: true`, creates the linked `Employee` row when a department is given, returns the temp password exactly once; the audit entry never contains it.
- `PATCH /api/admin/users/[id]`: name/status/roles/department; roles must exist as DB `Role` rows, department must be in the approved list; admins cannot deactivate themselves or drop their own Super Admin role.
- `POST /api/admin/users/[id]/reset-password`: issues a new one-time temp password, re-flags `mustChangePassword`.
- `GET /api/admin/users`: admin directory; `passwordHash` and all credential fields are excluded from the `select`.
- CLI: `npm run users:onboard -- --email ... --name ... --role ... --department ...` (same password rules; refuses unknown roles/departments or duplicate emails; warns when the role's permission bundle is not yet synced).
- Admin UI: Settings → Users & Roles (`src/components/admin/user-admin.tsx`) — add user, edit roles/department/status, reset password; the temp password is shown once in a copyable panel and never again. Non-admins only see their profile + change-password form.

**Finance: all finances need MD/CEO approval (Super Admin = owner break-glass)**
- `isFinanceApprover(user)` = roles `Super Admin | MD | CEO`. "Finance Manager" / legacy "Finance" can record charges and PENDING payments and request refunds, but cannot finalize.
- Server enforcement (403 otherwise): `POST /api/finance/payments` with `RECEIVED/REFUNDED/FAILED`; `PATCH /api/finance/payments/[id]` for `RECEIVED/REFUNDED/FAILED`; `POST /api/finance/reconciliation`; `PATCH /api/hrms/payroll-runs/[id]` to `PROCESSED`/`PAID`; `POST /api/hrms/payroll-payments`.
- UI: Finance and HRMS pages compute approver mode from session roles, hide approver-only buttons from request-mode users, and say "Awaiting MD/CEO approval" instead of showing dead actions. The finance server remains the source of truth.

**HRMS, CRM, search, reports, audit scoping**
- `scopedEmployeeIds(user)`: HR admins (`Super Admin, MD, CEO, HR Manager`) → unrestricted; Team Leader → self + employees whose `managerId` is the leader's Employee row or who share the leader's department; everyone else → self only. When no linked Employee row exists, the scope is empty (fails closed).
- `canManageEmployee(user, employeeId, { allowSelf })` backs attendance marking/correction, leave filing, employee-doc metadata/upload/download and payslip download. Team Leaders cannot mark their own attendance through HRMS (self check-in only). Employee PATCH requires HR admin (or Operations Manager as before).
- CRM: `crmScopeWhere` / `canAccessCrmRecord` / `assertCrmRecordAccess` give Team Leaders team/department scope; org-wide managers unchanged; others own + unassigned. Applied to leads list/detail and cases list/detail.
- `/api/reports`: org-wide managers see org data only within their permissions; Team Leaders/staff see own/team leads, cases, tasks and own productivity row only; `finance`/`hr` blocks are `{restricted:true}` unless the caller has `finance.*`/`hrms.*` or is a finance approver.
- `/api/search` uses the same employee and CRM scopes.
- `/api/audit-logs` is limited to admin roles (Super Admin/MD/CEO) and HR Manager.
- Sidebar nav only lists pages the role can actually use (role-aware entries for HRMS and Audit).

**Automated negative tests (mocked — no DB required):** `src/lib/authz-hardening.test.ts` (46 tests) and `src/lib/password.test.ts` (11 tests) cover the rules above: forced-password-change blocking, password change rejection paths, Finance Manager/HR Manager denied on all approval endpoints, MD/CEO/Super Admin allowed, admin API role/department validation, self-lockout guards, no hash or temp-password leakage into responses or audit, Team Leader attendance limited to team and never self, reports/audit scoping. `npm test` = 10 files, 177 tests passing (2026-12-17, VM without Postgres).

**Not verified in this environment:** DB-backed integration tests and migrations were not run against Postgres (no database reachable from this VM); `20261216090000_lead_external_ref_unique` and `20261217120000_user_password_policy` are unapplied here. Run `npm run db:precheck-external-ref` and take a backup before `prisma migrate deploy` on the server.

## 2026-12-16 - Phase 3 fortress hardening (additive)
- **Sensitive-field minimization:** GET /api/hrms/employees now returns selected fields only; salary/bank masked fields exposed only to HR manager/admin scope (no ankAccountEnc). GET /api/people excludes encrypted identifiers (returns masked only).
- **Dashboard finance masking:** collections metric hidden as Restricted for non-finance/non-manager sessions.
- **Security headers (next.config.js):** X-Content-Type-Options, Referrer-Policy, X-Frame-Options=SAMEORIGIN, Permissions-Policy (camera/mic off, geolocation self), X-DNS-Prefetch-Control. CSP/HSTS deferred for compatibility/HTTPS proxy verification.
- **Still open (critical/high):** full department/org record-scope across all HRMS/Finance/Reports/Docs/People mutations, per-route DB-backed authz tests, shared Redis rate limit deployed in prod, CSRF review, file AV scanning, backup restore drill on host, migration 20261216090000_lead_external_ref_unique apply after backup+duplicate check.

## 2026-12-18 - Chat, owner overview, leave policy, lead sources, bulk attendance
- **Chat tables are additive:** `Conversation`, `ConversationMember`, `ChatMessage` sit beside the legacy `InternalMessage`. Chat is internal messaging only — it is not end-to-end encrypted and the UI no longer says "safe and encrypted". Chat message bodies are not written to the audit log.
- **Owner (Super Admin) read-all:** `GET /api/messages/conversations?all=1` and `GET /api/messages/conversations/[id]` for a non-member are allowed only when `isSuperAdmin(user)`; every other account gets 403 for `?all=1` and **404** (existence not disclosed) for someone else's thread. The owner's non-member view is read-only (POST/PATCH return 403), does not create a membership, does not move any read marker and is intentionally not logged to the shared audit trail (which HR Manager and admin roles can read) so the view stays discreet. This is an accepted, owner-requested control: one account (Super Admin) can read every chat.
- **Lead sources / owner assignment:** adding, renaming or deleting a lead source needs a manager role, `admin.*` or `settings.*`; deleting a source still used by leads is refused. Assigning a new lead, reassigning a case or marking attendance for others follows `canAssignWork` / `canManageEmployee` on the server — the new selects in the UI are conveniences, not the control.
- **Bulk attendance:** both bulk routes run the same per-employee scope checks as the single-record routes (`canManageEmployee` with `allowSelf: false` for employees; batch-membership check for academy enrolments), dedupe rows per person and upsert the person's record for that day.
- **Leave policy:** single `PAID` type, 1/month accrual, carry-forward capped at 3, 12/year, enforced in `POST /api/hrms/leaves` (type, overlap, pending + approved usage against the balance).
- **Desktop notifications:** browser Notification API + 8s polling from the signed-in tab; no new server endpoint and no new data exposure (reuses `GET /api/notifications?unread=1`). Off switch removed at the app level by owner request; browser-level blocking remains under the user's control.

## 2026-12-18 - Self attendance, Meta/Google lead intake webhooks, AI call callback
- **Self attendance:** `POST /api/hrms/attendance/self` always acts on the signed-in user's own linked employee record (the body only names an action; no employeeId is accepted). Requires a session + same-origin, rate limited (40/min). Timestamps come from the server clock, never the browser. Each action writes an `EmployeeAttendance` / `BreakRecord` audit row. HR-marked rows remain untouched.
- **Webhook auth (no session by design):**
  - `POST /api/integrations/leads/meta` verifies `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with `META_APP_SECRET`, timing-safe); `GET` checks `hub.verify_token` against `META_VERIFY_TOKEN`. 503 while the secret is unset.
  - `POST /api/integrations/leads/google` requires `google_key == GOOGLE_ADS_LEAD_FORM_KEY` (timing-safe compare). 503 while unset.
  - `POST /api/integrations/ai-call/callback` requires `AI_CALL_WEBHOOK_SECRET` (header `x-ai-call-secret` / `x-webhook-secret` or `?secret=`), 503 while unset; recording URLs must be http(s) and are only stored/linked, never fetched.
  - `security.test.ts` asserts these three routes contain their signature/secret checks.
- **Idempotency / abuse:** provider lead ids are unique in `LeadIntakeEvent(provider, externalId)` and `Lead.externalRef` (`meta:<id>`, `google:<id>`), so replays cannot create duplicate leads; event payloads are stored for trace and are visible only through the admin-only `GET /api/integrations/leads` (returns event metadata, not payloads; secrets are returned as booleans only).
- **Automation outbound calls:** WhatsApp text/template goes only to the official WhatsApp Business Platform with `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`; AI call requests go only to `AI_CALL_PROVIDER_URL` with `AI_CALL_API_KEY`. Missing credentials produce `NOT_CONFIGURED` records, never simulated sends/calls. Both new event rules are disabled by default. Secrets stay in server env, never in the UI or database.
- **AI qualification:** the callback result sets `Lead.aiQualified/aiSummary/aiRequirements/aiIntent/score` and may move a `NEW`/`CONTACTED` lead to `QUALIFIED` (never CONVERTED/LOST); every result writes an audit row and a CALL Interaction remark. Call recordings live with the provider (URL stored on `AiCallRequest.recordingUrl`), accessible only through permission-checked lead APIs.
- **Attendance policy facts:** IST (UTC+5:30) server-side; 8h in office = 7h net + 40m lunch + 20m break; arrival window 9:00–9:45, departure 5:00–5:45; lunch/break allowance enforced per day in minutes.

## Legal & compliance vault (2026-12-18)
- **Who can open it:** every `/api/legal/*` route calls `requirePermission('admin.*')`; the `/legal` page shows a "limited to admins" card otherwise and the nav item is hidden. By default that means Super Admin, MD and CEO. `admin.*` is a Super Admin-only grant (Settings → Users & access). Verified live: an Employee session gets 403 on register, files, drive status, download and sync.
- **Files are private:** legal files live in the same private storage as other CRM documents (local `.data/uploads`, or Google Drive storage when `GOOGLE_DRIVE_MODE=enabled`) and are served only through `GET /api/legal/files/[id]/download` with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and a sanitised `Content-Disposition` (ASCII fallback + RFC 5987 UTF-8 name). No public URL, no static directory. Uploads are restricted to PDF/JPG/PNG/WEBP/TXT/DOC/DOCX/XLS/XLSX up to 20 MB and same-origin checked (`assertSameOrigin`), rate-limited (20/min).
- **Every open is recorded:** downloads and uploads write `LegalFileAccessLog` (UPLOAD / DOWNLOAD / DRIVE_SYNC) and the global `AuditLog` (`UPLOAD_LEGAL_FILE`, `DOWNLOAD_LEGAL_FILE`, `DELETE_LEGAL_FILE`, `SYNC_LEGAL_DRIVE`, register create/update/delete).
- **Google Drive mirror:** reads the owner's folder through its public "Anyone with the link" share — no Google token or service account is stored in the CRM for this. The folder id comes only from configuration (`LEGAL_DRIVE_FOLDER_ID` or the built-in default), never from the request, and is validated (`[A-Za-z0-9_-]{10,90}`) before it is placed in a URL (no arbitrary URL fetching). Only `drive.google.com` / `docs.google.com` / `drive.usercontent.google.com` are contacted; files > 40 MB are skipped; an HTML interstitial is never stored as a file. Sync is admin-only, same-origin, rate-limited (30/min), and copies at most 8 files per call. **The Drive folder itself is public to anyone holding the link** — the CRM copies are private, but the originals stay visible according to that share setting; change the share to restricted people if that is not wanted (the public sync would then stop working until OAuth is configured).
- **Removal semantics:** deleting a vault file removes only the CRM copy (and the register entry goes back to "Needed"); nothing is deleted in the owner's Google Drive. Removing a register entry never deletes its file.
- **Storage durability:** with local storage (the default) a redeploy on an ephemeral host clears stored copies; the register and file list remain and "Sync from Drive" restores Drive-sourced files. Configure `GOOGLE_DRIVE_MODE` or re-upload for uploads that must survive a redeploy.
