# Dreamz OS — Development Status

**Last updated:** 2026-12-12 (autonomous continuation)
**Overall:** FOUNDATION + CORE CRM/PIPELINE WORKFLOWS FUNCTIONAL (DB running/migrated/seeded)

## Environment (verified)
- Docker Desktop: running
- PostgreSQL: running (`dreamz-os-postgres`, postgres:16-alpine, port 5432) — no volumes deleted
- Prisma migration applied: `20261212051227_init`
- Synthetic seed applied

## Implemented (verified)
- [x] Auth (NextAuth credentials, JWT, bcrypt) + login
- [x] Server-side RBAC helpers on APIs (role/permission/wildcard) + RBAC tests
- [x] Audit logging for create/update/archive/stage-change/convert actions
- [x] Sensitive-data crypto (AES-256-GCM encrypt/decrypt + masking) + tests
- [x] DB-backed dashboard (real counts) + overdue follow-ups (leads) + overdue tasks lists
- [x] CRM Leads: create/list/detail/update/archive API; UI list with search/filter, status update, owner reassignment, archive, CSV export; lead detail page with follow-up scheduling, interaction logging, task creation, task completion, linked cases, **lead-to-case conversion**
- [x] Lead conversion API (`POST /api/leads/[id]/convert`) — creates case in vertical pipeline, creates stage history, marks lead converted, audited; smoke-tested against real DB
- [x] People API, Users API (RBAC-protected)
- [x] Tasks API (create/list/patch status) + Interactions API (create/list)
- [x] Configurable pipelines API + UI (6 vertical pipelines seeded)
- [x] Cases API (create/list/detail/update) + case detail page (stage history audit trail, interactions, tasks, stage move)
- [x] Pipeline stage transition API (transaction + stage history + audit log) and UI stage movement on all verticals
- [x] 6 vertical DB-backed case pages with links to case detail: Immigration, Academy, MBBS, Education, Infra (configurable, no solar/EPC assumptions), Foundation
- [x] HRMS/Finance/Documents/Settings DB-backed read pages
- [x] Tests: Vitest 11 passed (crypto + RBAC + ownership scope)
- [x] TypeScript typecheck passing
- [x] Production build passing

## Next priority slices (continue autonomously)
- [x] Dedupe review/controlled merge workflow: `GET /api/people/duplicates`, `POST /api/people/merge` (manager-only, transactional, audited) + `/dedupe` UI
- [~] Record-ownership scope enforcement added to CRM mutations (lead update/archive/convert, case update/stage); manager-only reassignment/merge. Department/org-unit scoping still partial across all modules
- [ ] Pagination/advanced filters on list APIs
- [x] Immigration vertical (end-to-end foundation): case details (country/visa/eligibility/outcome), eligibility assessments, visa applications, milestones, document checklist, appointments, case tasks/follow-ups/stage history. APIs + case detail UI + DB migration `immigration_checklist` + real DB smoke test.
- [ ] Academy CRUD: courses/batches/schedules/enrollment/attendance/assessments/fees
- [ ] MBBS/Education CRUD: preferences/applications/offers/milestones
- [ ] Foundation CRUD: beneficiaries/volunteers/programs/activities/donations
- [ ] Infra Solutions: configurable service catalog/requirements/proposals (no invented ops)
- [ ] HRMS workflows: employee CRUD, attendance marking/history, leave request/approval, employee docs/policy acknowledgements, payroll runs/items/cash-bank payments
- [ ] Finance workflows: charge/payment/allocation/receipt/refund APIs+UI; outstanding balances/collection reports
- [ ] Document upload/download (private storage, MIME/size validation, entity linking, permission checks, access audit logs)
- [ ] Auth hardening for production; IDOR tests; broader API/Playwright coverage

## Blocked (requires authorization/input)
- Dora CRM exports/credentials (no API assumed)
- Infra Solutions actual service catalog/workflow
- Google/WhatsApp/email credentials
- Real company data (not to be used)
- Production deployment

## Run (dev)
DB is up/migrated/seeded. `npm run dev` (http://localhost:3000). Login: `admin@dreamz.local` / `Password@123` (synthetic).



- [x] Language Academy end-to-end foundation: courses/fees, batches/teacher assignment, enrollment, attendance, mock/assessment results, fee charge creation/outstanding balances. APIs + Academy UI + real DB smoke test.
- [x] MBBS/Education end-to-end foundation: case details, preferences, applications, offer letters, milestones/checklists (generic case endpoints) + case detail UI panel + real DB smoke test.
- [x] HRMS foundation: employee CRUD, attendance marking, leave request/approval, payroll runs/items, cash/bank payroll payments. APIs + HRMS UI + real DB smoke test.
- [x] Finance foundation: charges, pending payment entry, mark-received approval, allocations, receipt JSON, refunds, outstanding balances, collection reporting. APIs + finance UI + real DB smoke test. (No unverified payment marked successful.)
- [x] Private document management foundation: upload/download APIs, MIME/size validation, entity linking, RBAC+sensitive-doc check, access audit logs, private local storage (no public URLs). UI + real DB/storage smoke test.
- [x] Security hardening slice: ownership checks added to task/interaction/appointment mutations; security guardrail test ensures all API routes have auth checks + document download access logging/sensitive check. Tests now 13 passing.
- [x] Reporting dashboard slice: /reports with real DB-backed MD/manager metrics (lead conversion, pending cases, collections/outstanding, counsellor productivity, attendance/employee activity) + reports API + nav link. Leads API supports pagination/filters params.
- [x] HRMS gaps slice: policy/acknowledgement/employee-doc/payslip APIs added. Foundation APIs added (programs/beneficiaries/volunteers/donations). Real DB smoke test passed.
- [x] Security/IDOR slice (partial): added ownership scoping to leads/cases list+detail GETs and task/interaction list scoping; fixed lead query OR conflict; added assertRecordAccess on lead/case GET; added RBAC tests for ownedWhere (14 tests total). tsc+build pass.
- [x] Phase 1 security audit (partial): produced API security coverage matrix in SECURITY.md; fixed high-risk IDOR gaps (immigration checklist/milestone [id] ownership checks, mbbs/education offer ownership+audit, document upload linked-case ownership check, lead/case detail GET ownership checks). Added security guardrail test for high-risk routes (15 tests total). tsc+build pass.
- [x] CRM UI slice: leads page now uses server-side pagination/filters (q/status/vertical/page) + pagination controls. Foundation page now has DB-backed operations UI (programs/beneficiaries/volunteers/donations) wired to existing APIs. tsc+build pass.
- [x] HRMS UI slice: added reporting-manager field, policies/NDA-offer doc metadata forms, payslips list wired to existing HRMS APIs. Build/tsc pass. DB-backed integration tests still blocked (Docker/5432 down).
- [x] DB-backed RBAC/IDOR integration tests (real Postgres): 13 tests passing covering unauthenticated access, cross-owner lead/case read+patch denied, owner/manager allowed, cross-owner task patch denied, finance report auth/role checks, HRMS permission denial. Full suite 28 tests. tsc+build pass.
- [x] Security slice: document list scoped for non-managers (uploaded-by/owned-case links); document download enforces linked-case ownership. DB-backed integration tests expanded to 15 (30 total suite) including document download IDOR deny/allow. tsc+build pass.
- [x] DB-backed RBAC integration expanded: finance charge create forbidden/allowed (real DB), HRMS leave forbidden without permission. Total 33 tests passing. Audit log cleanup done for test-created charge. tsc+build pass.
- [x] DB-backed integration tests expanded (real Postgres): immigration case PATCH cross-owner denied/owner allowed, people merge non-manager denied, document upload linked-to-other-case denied. Suite: 37 tests passing. tsc+build pass.
- [x] DB-backed integration tests expanded: finance refund forbidden/allowed (real DB), MBBS cross-owner PATCH denied. Suite: 40 tests passing. tsc+build pass.
- [x] DB-backed integration tests expanded: finance payment status PATCH + receipt GET forbidden without finance permission; HRMS payroll run create forbidden without hrms permission. Suite: 43 tests passing. tsc+build pass.
- [x] DB-backed integration tests expanded: reports/users unauth+forbidden checks, finance payment create forbidden + default-PENDING verified, education cross-owner PATCH denied. Suite: 49 tests passing. tsc+build pass.
- [x] Real DB E2E smoke (cleaned up): Finance charge->pending->received->receipt->refund passed. HRMS employee->attendance->leave approval->payroll run/item->cash payment paid passed. DB preserved.
- [x] DB-backed integration tests expanded: HRMS payroll payment and foundation donation forbidden without permission. Suite: 51 tests passing. tsc+build pass.
- [x] DB-backed integration: finance payment-status PATCH permitted path marks payment RECEIVED and charge PAID (real DB, cleaned up). Suite: 52 tests passing. tsc+build pass.
- [x] DB-backed integration tests expanded: cross-owner lead convert denied, cross-owner task create on чужой case denied. Suite: 54 tests passing. tsc+build pass.
- [x] DB-backed integration: leads list ownership scoping verified (non-manager cannot see other owner's lead; manager can). Suite: 56 tests passing. tsc+build pass.
- [x] DB-backed integration: sensitive document download denied for non-manager role (real DB, cleaned up). Suite: 57 tests passing. tsc+build pass.
- [x] DB-backed integration: leads list pagination/filter response verified (page/limit/status/vertical). Suite: 58 tests passing. tsc+build pass.
- [x] DB-backed integration: HRMS attendance create forbidden without hrms permission. Suite: 59 tests passing. tsc+build pass.
- [x] DB-backed integration: academy course create forbidden without academy permission. Suite: 60 tests passing. tsc+build pass.
- [x] Case detail unified activity timeline added (interactions/tasks/stage history/appointments merged). tsc+build pass. DB preserved.

## 2026-12-12 - HRMS workflow slice (payroll approval + attendance correction)
- Added PATCH /api/hrms/payroll-runs/[id] (hrms permission, status transition DRAFT/PROCESSED/PAID, audit log). DB-backed integration test: owner with hrms.* can transition DRAFT->PROCESSED (200, DB verified); non-hrms user blocked (403). Test records cleaned up.
- Added PATCH /api/hrms/attendance/[id] (hrms permission, attendance correction with remarks, audit log). DB-backed integration test: correction persists (status/remarks verified); cleaned up.
- HRMS UI: payroll runs show Approve/Process and Mark Paid actions (DB-backed via PATCH). Attendance table shows correction actions (PRESENT/ABSENT/LATE/HALF_DAY) with remarks.
- Real DB smoke (tsx, cleaned up): payroll run DRAFT->PROCESSED->PAID, payroll item PAID, payroll payment BANK recorded; attendance ABSENT->PRESENT correction persisted.
- Verified: npm test 64 passed (4 files, includes 49 DB-backed RBAC/integration cases in api-rbac.integration.test.ts), npx tsc --noEmit pass, npm run build pass.
- Not complete: HRMS self-service dashboard, leave balances, employee doc/NDA upload workflow (metadata only), policy acknowledgement end-to-end UI, department management/access restrictions, payroll calculation automation, payslip generation/download, HR reports/notifications; Finance approvals/reconciliation/refund workflow completion; remaining vertical/Foundation/Infra end-to-end workflows; comprehensive per-mutation RBAC/IDOR + cross-department + Playwright e2e; rate limiting/auth hardening/backup-restore drill.

## 2026-12-12 - HRMS leave balances/scoped approvals + Finance refund approval/reconciliation slice
- HRMS leave: added GET /api/hrms/leaves/balances?employeeId=&year= (configurable default allowances, computes used from approved leave requests, upserts LeaveBalance tracking records). Added employee-specific leave history filter (GET /api/hrms/leaves?employeeId=).
- HRMS leave approval hardened: PATCH /api/hrms/leaves/[id] now enforces manager/department scope (HR Manager/MD/Super Admin/Operations Manager privileged; otherwise direct manager or same-department Dept Head only), updates leave balance on approval, creates in-app notification for employee-linked user, audits decision.
- HRMS UI: leave balances + employee leave history panel (select employee/year, shows allowance/used/remaining and history).
- Finance refund workflow: POST /api/finance/payments/[id]/refund now creates a PENDING refund request (REFUND_REQ: reference) with audit; approval is via existing payment status PATCH to REFUNDED (or FAILED to reject). UI shows Request refund / Approve refund / Reject actions accordingly.
- Finance reconciliation: added GET/POST /api/finance/reconciliation (mode/date summary + audited reconciliation record). Finance UI shows cash/bank reconciliation summary and record form; outstanding balances table added.
- Receipt download: GET /api/finance/payments/[id]/receipt?download=1 returns audited HTML receipt download; UI has download link.
- DB-backed tests added (real Postgres, cleaned up): leave balances returned; cross-department/non-manager leave approval blocked (403); HR Manager approval creates notification; refund request creates PENDING REFUND_REQ; refund approval PATCH to REFUNDED persists; reconciliation summary allowed/blocked by permission; receipt download returns HTML.
- Verified: 
pm test 68 passed (4 files, 53 DB-backed RBAC/integration cases in api-rbac.integration.test.ts), 
px tsc --noEmit pass, 
pm run build pass.
- Not complete: HRMS self-service dashboard, NDA/offer/policy end-to-end upload+ack workflow, payroll calculation automation/configurable salary components, payslip generation/secure download, HR reports/notifications beyond leave approval; Finance allocation verification UI/workflow depth, exports, approval permissions beyond finance.*, reconciliation matching workflow; remaining vertical/Foundation/Infra end-to-end workflows; comprehensive per-mutation RBAC/IDOR + cross-department + Playwright e2e; rate limiting/auth hardening/backup-restore drill.

## 2026-12-12 - HRMS payslip/doc upload-download + policy acknowledgement slice
- Added GET /api/hrms/payslips/[id]/download (hrms permission, audited HTML payslip download).
- Added POST /api/hrms/employee-docs/upload (multipart, private storage, MIME/size validation, audited) and GET /api/hrms/employee-docs/[id]/download (hrms permission, audited, private file stream).
- HRMS UI: real employee document upload (file), document download links, policy acknowledgement action, payslip download links.
- DB-backed integration tests (real Postgres, cleaned up): payslip HTML download; employee doc upload+download round-trip from private storage.
- Verified: 
pm test 70 passed (4 files, 55 DB-backed RBAC/integration cases in api-rbac.integration.test.ts), 
px tsc --noEmit pass, 
pm run build pass.
- Remaining: HRMS self-service dashboard, payroll calculation automation/configurable salary components, HR reports/notifications depth, department management UI; Finance exports/allocation verification depth; Foundation/Infra/remaining vertical end-to-end workflows; comprehensive per-mutation RBAC/IDOR + cross-department + Playwright e2e; rate limiting/auth hardening/backup-restore drill; role-specific dashboards.

## 2026-12-12 - HRMS employee self-service workspace (DB-backed)
- Added GET /api/hrms/self-service (session user -> linked employee by userId; returns own profile, balances, attendance, leave history, payslips, documents, policy ack status). Non-HR users blocked from requesting other employeeId (403).
- Added /my-workspace UI (My Workspace): profile, leave balances, leave request submission, leave history, attendance, payslips download, documents download, policy acknowledgement.
- Updated nav with My Workspace link.
- Access control fixes: leave POST allows self-service only for own linked employee (HR retains full access); policy ack allows self-service only for own linked employee; payslip download and employee-doc download allow own linked employee OR hrms.*.
- DB-backed integration tests (real Postgres, cleaned up): self-service returns own linked employee; blocks cross-employee self-service read (IDOR); blocks self-service leave creation for another employee (IDOR); blocks self-service policy ack for another employee (IDOR).
- Verified: 
pm test 74 passed (4 files, 59 DB-backed RBAC/integration cases in api-rbac.integration.test.ts), 
px tsc --noEmit pass, 
pm run build pass.
- Remaining: HRMS onboarding/offboarding workflows, department management UI, configurable payroll salary components/calculation/preview, HR reports/notifications depth; Finance exports/allocation verification/reconciliation matching depth; Foundation/Infra/remaining vertical end-to-end workflows; comprehensive per-mutation RBAC/IDOR + cross-department + Playwright e2e; rate limiting/auth hardening/backup-restore drill; role-specific dashboards.

## 2026-12-12 - Finance exports + backup/restore drill
- Added GET /api/finance/exports/payments and GET /api/finance/exports/charges (finance.* permission, audited CSV download). Finance UI has export buttons.
- DB-backed integration tests: payments export returns CSV for finance user; blocked without finance permission.
- Backup/restore drill (isolated, did NOT touch active DB): pg_dump backup created (ackups/dreamz-os-20261212-150713-safe.sql, 608520 bytes). Restored to isolated dreamz_os_restore_test (RESTORE_EXIT=0), verified counts matched active DB (User 5/5, Employee 2/2, Lead 4/4, Payment 1/1), then dropped test DB.
- Verified: 
pm test 76 passed (4 files, 61 DB-backed RBAC/integration cases), 
px tsc --noEmit pass, 
pm run build pass.

## 2026-12-12 - Payroll calculation preview (configurable, no statutory deductions)
- Added POST /api/hrms/payroll-preview (hrms.*): configurable basic+earnings/deductions preview; explicitly reports no statutory deductions configured (owner-approved). Supports future statutory config without schema rewrite.
- Updated POST /api/hrms/payroll-runs/[id]/items to accept basicSalary+components and compute gross/deductions/net server-side (backward compatible with manual gross/deductions/net).
- HRMS UI: payroll calculation preview form (fills payroll item amounts).
- DB-backed integration tests: preview calculation; component-based payroll item creation persists computed amounts.
- Verified: 
pm test 78 passed (4 files, 63 DB-backed RBAC/integration cases), 
px tsc --noEmit pass, 
pm run build pass.

## 2026-12-12 - Automation engine foundation (configurable, DB-backed logs)
- Added src/lib/automation.ts: rule engine with idempotent daily dedupe (AuditLog), in-app notifications, failure logging (AUTOMATION_ERROR), dry-run mode.
- Rules implemented (real DB queries): overdue follow-up reminder (Lead.nextFollowUpAt), overdue task reminder, stale lead alert (configurable days), pending leave approval reminder, pending refund approval alert, due/overdue charge reminder.
- Added APIs: POST /api/automations/run (manager/admin, dryRun/ruleIds), GET /api/automations/rules, GET /api/automations/logs (execution history from AuditLog).
- Added /settings/automations UI (run now/dry run, rules list, execution history) + Settings link.
- DB-backed tests: non-manager blocked (403), admin dry-run returns results, manager can list rules.
- Verified: 
pm test 81 passed (4 files, 66 DB-backed RBAC/integration cases), 
px tsc --noEmit pass, 
pm run build pass.
- Not complete: cron scheduler wiring/Windows task/hosting scheduler, external email/WhatsApp actions (awaiting credentials), admin enable/disable persistence (file/DB config), more rules per vertical, retry queue.


## 2026-12-14 - Call tracking (official phone / APK sync) - CRM-side foundation
- Added additive Prisma models + migration `20261214083906_add_call_tracking`: `EmployeeDevice` (hashed device token, active/revoked, issued-by audit) and `CallLog` (employee/device, direction, phone number, contact name, start/end, duration, status, externalId idempotency, optional recording metadata/storage key). No DB reset; migration applied.
- Added secure device-token auth (`src/lib/call-device-auth.ts`, SHA-256 hashed token, shown once at registration).
- Added APIs (RBAC/audited): `POST /api/calls/ingest` (device-token JSON ingest, idempotent by device+externalId), `POST /api/calls/ingest/recording` (device-token multipart recording upload, private storage, 25MB cap), `GET /api/calls` (manager/HR scoped list; non-manager scoped to own linked employee), `GET /api/calls/stats` (today/filtered totals + per-employee summary: calls/connected/missed/unique numbers/talk time), `GET/POST /api/calls/devices` (register device + one-time token), `PATCH /api/calls/devices/[id]` (revoke/reactivate), `GET /api/calls/[id]/recording` (RBAC-protected private recording download).
- Added `/calls` UI (passport shell): today summary, per-employee summary, call logs table, device registration/token reveal, device revoke/reactivate, API contract panel.
- Added `calls.* / calls.read / calls.manage` permissions (seed + DB upsert). Security guardrail test updated to accept `authenticateDevice()` as valid auth for device endpoints.
- Tests: `src/lib/calls.integration.test.ts` (real DB) covers device-token ingest, idempotent update, bad-token reject, manager list, permission deny, missing-recording 404. Cleanup only test-created rows.
- Verification (this slice): `npx tsc --noEmit` pass; `npm test` = 5 files passed, 87 tests passed (includes 6 call-tracking integration tests); `npm run build` pass (includes /calls and /api/calls/* routes).
- **External dependency (not faked):** the Android APK itself (call-log/recording capture + background sync + Android permissions) is NOT built in this Next.js repo. CRM-side contract is ready; APK must be built as a separate Android project and configured with the issued device token + server URL.

## 2026-12-16 - Phase 2 security hardening + AI foundation (additive)
- **Security fixes (code):** Meta webhook signature verification now fails closed when META_APP_SECRET is missing (explicit non-prod opt-in only via META_ALLOW_UNSIGNED_WEBHOOK=true); added basic in-memory rate limiting for Meta webhook and NextAuth auth handler (src/lib/rate-limit.ts). Added DB-enforced idempotency for Meta lead ingestion by making Lead.externalRef unique (additive migration 20261216090000_lead_external_ref_unique) and handling Prisma P2002 duplicate races.
- **RBAC hardening:** /api/users restricted to manager/admin with settings.*/dmin.* (no general CRM directory exposure); audited read. Documents list already scoped for non-managers (reviewed). Further HRMS/finance/reports per-record/department scoping remains required.
- **AI foundation (modular, no architecture rewrite):** added src/modules/ai/{schemas,security,services,providers} and GET /api/ai/lead-intelligence (permission-scoped crm.*, ownership-scoped lead reads, Zod validation, audit logging). Deterministic baseline dreamz-lead-baseline@2026-12-16.v1 returns score/conversion probability/priority/reasons/recommended next action + source-quality summary. No direct DB access exposed externally; no autonomous consequential actions.
- **Training workspace (separate):** created i-training/README.md (+ data/features/pipelines/models dirs) with PII/redaction/Kaggle TPU guidance.
- **Docs:** added docs/AI-ARCHITECTURE.md, docs/AI-SECURITY-REQUIREMENTS.md, docs/LEAD-INTELLIGENCE-PLAN.md; updated SECURITY.md.
- **Verification:** 
px tsc --noEmit pass; 
pm test pass (5 files, 87 tests, 0 failed); 
pm run build pass.
- **Not completed / blockers:** migration 20261216090000_lead_external_ref_unique created but not applied in this audit run (Prisma migrate status could not reach DB via CLI here; DB-backed tests did pass). Needs 
px prisma migrate deploy on target/active DB when confirmed. Broader per-route RBAC/department scoping, shared-store rate limiting, Playwright execution, live Meta/WhatsApp/SMTP/Drive/deploy verification remain external/incomplete.

## 2026-12-16 - Phase 2B hardening slice (partial, DB unavailable)
- **Priority 1 (blocked):** attempted DB connectivity/duplicate check and migration-status verification; Docker/Postgres unavailable (localhost:5432 unreachable, Docker engine pipe not found). No migration applied, no DB reset/changes. Migration 20261216090000_lead_external_ref_unique remains pending apply after backup+duplicate check.
- **Priority 2 (partial):** added minimal scoped user-picker endpoint GET /api/users/options (authenticated, id+name only) and switched leads/messages UI to it; kept /api/users admin/manager-restricted. Documents/finance/HRMS/reports full record+department scoping still incomplete.
- **Priority 3 (partial):** upgraded rate limiter to async shared Redis-compatible adapter (UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN when configured) with in-memory fallback/fail-safe; auth + Meta webhook use it.
- **Verification:** 
px tsc --noEmit pass; 
px vitest run src/lib/crypto.test.ts src/lib/rbac.test.ts src/lib/security.test.ts pass (3 files, 15 tests). DB-backed integration tests (pi-rbac.integration.test.ts, calls.integration.test.ts) and 
pm run build not rerun in this slice after last edits except prior build/tsc in session; DB tests blocked by unavailable Postgres.
- **External blockers:** Docker/Postgres down, VPS/DNS/hosting creds, Meta/WhatsApp/SMTP/Drive live creds, Playwright browser install/Android build.

## 2026-12-16 - Phase 2C premium slice (independent, additive)
- **Global Search (B, partial-complete):** added permission-aware GET /api/search?q= (scoped leads/cases/tasks/employees/documents; no cross-scope leaks; min 2 chars; capped results) and GlobalSearch client (Ctrl+K, grouped results, keyboard nav, loading/empty/error states, direct navigation). Integrated into app shell header.
- **Notification Center (F, partial-complete):** added GET/PATCH /api/notifications (user-scoped, unread count, mark read/all read) and /notifications page (unread/read UI, refresh, mark-all-read). Added nav item + unread badge in shell.
- **Nav/UI:** added Notifications bookmark, Alerts button with unread count; kept existing passport layout/mobile behavior intact.
- **Verification:** 
pm run build PASS; 
px tsc --noEmit PASS (after build). DB-backed tests not rerun (Postgres/Docker unavailable).
- **Not done in this slice:** Executive Command Center enhancements beyond existing dashboard, Smart Productivity Center, premium lead bulk actions/saved views/tags, Workflow Automation UI expansion beyond existing page, Reports/Export Center filters, Audit & Activity Explorer, full performance audit/indexes, Playwright execution.

## 2026-12-16 - Phase 2E slice (additive)
- **Smart Productivity Center:** added /workspace page (tasks, overdue/upcoming, today's follow-ups, assigned leads, recent notifications, quick task create, mark task done, mark notification read, personal activity summary via existing APIs). Added nav bookmark.
- **Verification:** 
pm run build PASS.
- **Still pending (not claimed):** bulk lead assignment/status APIs+UI, lead tags/saved views/duplicate warnings/follow-up scheduling UI, reports date/dept/employee filters + CSV exports parity, full role-specific dashboard scoping, remaining RBAC audit across HRMS/Finance/People/Documents/Cases/Leads/Users/exports with targeted DB-backed tests, Playwright. DB still unavailable.

## 2026-12-16 - Phase 3 fortress slice (additive)
- Hardened sensitive responses: HRMS employees list no longer returns encrypted bank fields; salary/bank masked only for HR manager/admin scope. People API excludes encrypted passport/national ID fields.
- Dashboard hides collections from non-finance/non-manager sessions.
- Added baseline security headers in 
ext.config.js (nosniff, referrer policy, frame sameorigin, permissions policy, DNS prefetch off). CSP/HSTS deferred pending compatibility/HTTPS verification.
- Verification: 
pm run build PASS.
- Blocked: DB-backed authz tests, migration apply, Redis prod config, backup/restore drill, Playwright, live infra.

## 2026-12-17 - Access hardening + onboarding + role-aware dashboards (additive)
- **Org source of truth:** `src/lib/org.ts` (12 approved departments, 8 approved roles, permission bundles, finance approver/admin/HR-admin role lists). `npm run roles:sync` is idempotent and never removes legacy roles or grants.
- **Secure onboarding:** `User.mustChangePassword` / `passwordChangedAt` (migration `20261217120000_user_password_policy`, additive), forced change at `/change-password` enforced by `requireUser` (API 403 `PASSWORD_CHANGE_REQUIRED`) and by the `(app)` layout; `src/lib/password.ts` policy (min 12, upper/lower/digit/symbol) and CSPRNG temp passwords; bcrypt cost 12 only. New admin-side APIs (`/api/admin/users`, `/api/admin/users/[id]`, `.../reset-password`, `/api/admin/roles`) and self-service `/api/account/password`. Onboarding CLI: `npm run users:onboard -- --email ... --name ... --role ... --department ...` (prints temp password once). Admin UI: Settings → Users & Roles (add user, change roles/department/status, reset password, one-time password panel).
- **Finance = MD/CEO approval:** `isFinanceApprover` (Super Admin / MD / CEO) enforced on payment finalization, refund approval, reconciliation, payroll run PROCESSED/PAID and payroll payments; Finance Manager/HR Manager record requests only. UI shows approver vs request mode and hides approver actions.
- **Scoping:** HRMS reads/writes via `scopedEmployeeIds` / `canManageEmployee` (HR admins all; Team Leader self + team/department, never marks own attendance via HRMS; others self); CRM leads/cases via `crmScopeWhere` / `assertCrmRecordAccess`; `/api/reports` own/team vs org and `{restricted:true}` for finance/HR without permission; `/api/search` scoped; `/api/audit-logs` admin roles or HR Manager only. Role-aware dashboard views (owner/operations/finance/hr/team/staff); Settings page shows user admin only to admins.
- **Deployment:** `.env.example` restored/updated; `DEPLOYMENT-RUNBOOK.md` domain `dreamzpower.xyz`, backup → `npm run db:precheck-external-ref` → `prisma migrate deploy` → `npm run roles:sync`; `package.json` scripts `db:precheck-external-ref`, `roles:sync`, `users:onboard`, `db:migrate:deploy`.
- **CSS/UI:** badge/alert/empty-state utilities; mobile table and reduced-motion rules; nav hides pages a role cannot use.
- **Tests added (mocked, no DB):** `src/lib/authz-hardening.test.ts`, `src/lib/password.test.ts`.
- **Not verified here:** no Postgres in this VM — DB-backed integration tests were skipped and neither the `lead_external_ref_unique` nor the `user_password_policy` migration was applied; nothing was pushed to GitHub.

## 2026-12-18 - Passport experience polish (preloader, cover, bookmarks, page-flip sound) (additive)
- **Preloader:** `src/components/passport-preloader.tsx` mounted in `src/app/layout.tsx`. A CSS-3D passport revolves once (~1.0s) then fades (~0.5s) on every full page load. Skipped for `prefers-reduced-motion` and below 900x560px; locks scroll via `html.dp-preloading`.
- **Login passport:** `src/app/login/page.tsx` rewritten as a closed midnight-blue "ambassador passport" cover (inline SVG gilded crest `src/components/passport-emblem.tsx`, guilloche, gold frame, chip, MRZ). Clicking the cover (or "OPEN PASSPORT →" CTA on it) plays a cover-open sound and swings the cover 180° around the left spine (1.05s) to reveal the inside endpaper on the left, the Identity Check / sign-in page on the right, and six locked section bookmarks sliding in on the right edge. Closed state: page is `inert` + `aria-hidden`; focus moves to the email field after the cover settles. ≤1099px shows the form directly, no 3D cover. Sign-in logic (next-auth credentials, dev-only prefill) unchanged.
- **Bookmarks in the app:** unchanged role-aware right-edge bookmarks (`passport-bookmarks`), now accompanied by the flip sound and sound toggle.
- **Page-flip + sound:** `src/lib/sound.ts` synthesises the paper-flip and cover-open sounds with Web Audio (filtered noise; no audio assets, no third-party requests; silently skipped if audio is unavailable). `PageFlip` calls `playPageFlip()` on each route change; overlay animation pinned to 1.05s to match the sound. `SoundToggle` on the login screen (fixed bottom-right) and in the app-shell header; preference persisted in `localStorage["dp_sound"]`.
- **Accessibility:** sound toggle has `aria-pressed` + descriptive label; cover button has focus ring and label; hidden cover faces carry `visibility:hidden` / `aria-hidden` for the state they are turned away from.
- **Tests/e2e:** `e2e/critical.spec.ts` updated for the two-step desktop flow (open cover → fill → submit) with a helper that also passes on mobile layouts; not run here (no Playwright browser or database in this VM). `npx tsc --noEmit` exit 0; `npx vitest run` 10 files / 177 tests passed; `npm run build` exit 0.
- **Not verified here:** visual/animation and audio check in a real browser (no browser in this VM). Preview served `/login` with HTTP 200 and the cover/preloader/bookmark markup present; `/` redirected to `/login` (307).

## 2026-12-18 (later) - Mobile layout, responsive viewport, working local database + role accounts
- **Viewport:** `src/app/layout.tsx` now exports `viewport` (`width=device-width, initialScale=1, viewportFit=cover`, `themeColor #0c1220`); pinch-zoom stays enabled. `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` confirmed in the served HTML of `/login` and `/dashboard`.
- **Mobile app shell (≤1100px):** the desktop cover and right-edge tab rail are replaced by a sticky passport top bar (`☰` index button · "DREAMZ POWER · PASSPORT" + current page · alerts bell with unread badge) and a slide-in **passport index drawer** (`ps-index`): emblem + holder name/role, the role-aware section list (44px+ targets, active section in maroon), Change password and Sign out. Backdrop click / Escape closes it, focus returns to the index button, page scroll locks while open, and it auto-closes if the window widens past 1100px. Desktop markup/styles are unchanged.
- **Mobile page treatment:** full-bleed paper page, safe-area padding (notch/home bar), wrapped page header, watermark scaled down, 16px form fields on ≤820px (prevents iOS focus zoom), two-column inline forms collapse to one column on ≤560px, `overflow-x: clip`, and `@media (hover: none)` removes sticky hover lifts. The page-flip overlay now sweeps the full phone viewport (`position: fixed`, `100svh`).
- **Login on small screens:** the form is shown directly (no 3D cover), sound toggle moves below the page, stamp row stacks under 380px.
- **Performance on phones:** `BackgroundScene` uses 36 instead of 110 particles and half the papers at ≤820px, caps DPR at 1.5, pauses its animation loop when the tab is hidden, and paints one static frame for `prefers-reduced-motion`. Preloader was already desktop-only.
- **Local database:** PostgreSQL 15 installed and running in this workspace; `.env` created locally (generated secrets; not in any repo). Applied all 7 migrations including `20261216090000_lead_external_ref_unique` and `20261217120000_user_password_policy`. Fixed a UTF-8 BOM at the start of the `20261216090000_lead_external_ref_unique/migration.sql` file that made Postgres reject the file (stripped the BOM only; SQL unchanged). `prisma/seed.ts` now loads `.env` through `scripts/lib/env.ts` so `npm run prisma:seed` works.
- **Scripts:** `scripts/ensure-db.sh` (`npm run db:ensure:local`) bootstraps the local DB (installs/starts Postgres if needed, creates role+DB, `prisma migrate deploy`, first-run seed only when the DB is empty). `scripts/dev-accounts.ts` (`npm run users:dev-accounts`) idempotently creates 17 local accounts covering all 8 approved roles and 12 departments, with employee records and manager links; refuses to run when `NODE_ENV=production` or the DB host is not localhost. README has the account table.
- **Role sync:** `npm run roles:sync` created the 8 approved roles, 18 permissions, 56 grants.
- **Verified against the real DB:** POST `/api/auth/callback/credentials` → session shows the right role for `admin`, `md`, `ceo`, `hr`, `ops`, `lead`, `finance`, `counsellor` (all 17 accounts created; 8 sampled for sign-in). `/api/admin/users`: 200 for admin/md, 403 for finance/hr/counsellor. `/api/audit-logs`: 200 for admin/md/hr, 403 for finance/counsellor. `/api/reports?section=finance`: restricted/403 for counsellor, allowed for admin/md/hr/finance. `/dashboard` renders for every sampled role.
- **Checks:** `npx tsc --noEmit` exit 0; `npx vitest run` 10 files / 177 tests passed; `npm run build` exit 0. Fresh-database bootstrap of `ensure-db.sh` tested on a throwaway database (17 users, 12 roles, 18 permissions) and then dropped.
- **Not verified here:** no browser in this VM, so the mobile layout has not been visually inspected at device widths — CSS was written against the existing markup and the SSR HTML was checked for the viewport meta, mobile bar and drawer. Playwright e2e still not run (no browser).
- **Persistence note:** Postgres data lives in the workspace VM (`/var/lib/postgresql`), not in the project tree; if the VM is rebuilt, `bash scripts/ensure-db.sh` recreates the demo database and accounts. On a real server use a managed/locked-down Postgres (DEPLOYMENT-RUNBOOK.md).
- **DB-backed integration tests now run:** with a real database present, `src/lib/api-rbac.integration.test.ts` no longer skips. Three stale assertions still encoded the pre-2026-12-17 policy (a legacy "Finance" role finalizing a payment, HR Manager processing payroll, Finance approving a refund) and failed with 403. Updated them to the owner policy: finance roles and HR Manager are denied (403, record unchanged), and MD / CEO approvers succeed (200, record finalized). Vitest is back to 10 files / 177 tests passing, now including the DB-backed suite.

## 2026-12-18 (later still) - Name-based employee emails, per-user permissions, Super Admin dashboard above MD/CEO
- **Employee emails are the person's own name.** New helper `src/lib/employee-email.ts` builds `firstname.lastname@dreams.local` (lowercase ASCII, accents stripped, separators collapsed; `first.last2@` on a name collision). Used by the local accounts (`scripts/dev-accounts.ts`), the onboarding CLI (`npm run users:onboard` now derives the email from `--name`; `--email` is only an override), the admin "Add user" API (email optional in Settings → Users & access) and the demo seed (`prisma/seed.ts`). The 17 local accounts were **renamed in place** (same user id, password hash, roles, records, employee links) from `admin@/md@/hr@/finance@…@dreamz.local` to name-based `@dreams.local` addresses — e.g. `system.admin@dreams.local` (Super Admin/owner), `rakesh.sharma@dreams.local` (MD), `anita.verma@dreams.local` (CEO), `neha.gupta@dreams.local` (HR), `priya.sharma@dreams.local` (Counsellor). No `@dreamz.local` addresses remain (17 logins + 0 legacy; one standalone trainer employee record updated too).
- **Rename utility for real servers:** `npm run users:name-emails` (`scripts/rename-employee-emails.ts`) — `--dry-run` to preview, converts role-mailbox local parts and the legacy `@dreamz.local` domain (or `--all` for every non-conforming address), including employee records without a login. Collisions get a numeric suffix.
- **Per-user permissions:** additive `UserPermission` model + migration `20261218120000_user_permissions` (applied). `getUserWithAccess()` returns role permissions ∪ direct grants; `src/lib/auth.ts` re-reads access in the JWT callback on every session check, so grants/revokes apply on the next request without re-login (and a deactivated account loses roles/permissions immediately). Settings → Users & access → Edit now shows every permission: green "via role" pills (inherited, locked) and tappable direct-grant pills; the table lists each person's direct grants. API: `GET /api/admin/users` returns `permissionCatalog` + `directPermissions`; `PATCH /api/admin/users/[id]` accepts `permissions: [...]` (validated against DB `Permission` rows, audited as `UPDATE_USER_ACCESS` with before/after).
- **Super Admin is strictly above MD/CEO:** new helpers `isSuperAdmin`, `canAdministerUsers`, `canManageUser`, `canGrantPermission`, `canAssignRole`, `requireSuperAdmin`. Only a Super Admin may grant/revoke `admin.*` or `*` per user, assign or remove the Super Admin role, create a Super Admin, or edit/reset another Super Admin account (MD/CEO get 403; enforced in users, `[id]` and reset-password routes). Super Admin also keeps finance-approver break-glass.
- **Two dashboards:** `src/lib/dashboard-view.ts` (`resolveView`/`VIEW_TITLES`) replaces the inline logic in the dashboard page. Super Admin → `admin` view (**"Super Admin command centre"**: everything the leadership view shows plus active accounts, temporary passwords, audit events today, permission count, latest recorded changes, and links to Users & access / Audit). MD and CEO → `owner` view (**"Leadership overview"**, unchanged title). Other roles keep their desks.
- **Task assignment to everyone/everything:** leadership (Super Admin, MD, CEO) and the org-wide operations view get an "Assign a task to anyone" panel (`src/components/admin/leadership-task-form.tsx`) backed by the real `POST /api/tasks`: pick any active person and optionally any lead or case (recent 40 each). API hardening: assigning a task to someone else now requires a manager/leadership role, and the assignee must be an active user (POST + PATCH).
- **Tests:** new `src/lib/employee-email.test.ts` and `src/lib/dashboard-view.test.ts` (views + permission guard rails). `src/lib/api-rbac.integration.test.ts` gained 4 DB-backed tests: direct grant/merge/revoke, MD blocked from `admin.*`/`*`/Super Admin accounts/role, name-derived email on user creation, MD task assignment vs employee 403. `authz-hardening.test.ts` mocks updated for the new Prisma delegates. `npx tsc --noEmit` exit 0; `npx vitest run` 12 files / 201 tests pass; `npm run build` exit 0.
- **Verified live against Postgres:** sign-in with the new emails for all 8 roles lands on the right dashboard (admin → "Super Admin command centre", MD/CEO → "Leadership overview", HR/ops/lead/finance/employee desks); old `admin@dreamz.local` no longer signs in. Granting `reports.*` to Priya as admin made her existing session's `GET /api/reports?section=finance` go 403 → 200 without re-login (admin API stayed 403), and revoking returned it to 403. MD could not grant `admin.*`, edit the Super Admin or assign Super Admin (403 each); MD did assign a task to Priya linked to `lead-demo-1` (201), she saw it via `GET /api/tasks`, and her attempt to assign a task to someone else was 403 (test task then removed).
- **Not verified here:** no browser in this VM — the new Settings permission pills and the Assign-task panel were checked through the served HTML/APIs, not visually; Playwright e2e not run.

## 2026-12-18 (god mode on the dashboard)
- **Owner dashboard = full user administration.** The Super Admin "admin" view now embeds the complete `UserAdmin` manager directly on `/dashboard` (`#god-mode`, "God mode · owner only"): add user (name → `firstname.lastname@dreams.local`, one-time temporary password, roles, department, designation), edit any user (name, status, roles, department, designation, extra per-user permissions), reset password, and the role → permission overview. The Super Admin console cards/button now jump down to this section (the same manager stays available at Settings → Users & access).
- **UI mirrors the server guard rails:** `UserAdmin` takes a `superAdmin` prop (passed as `isSuperAdmin(sessionUser)` from Settings and always `true` in the owner dashboard). For MD/CEO the `Super Admin` role chip and the `*` / `admin.*` permission pills are shown locked ("Super Admin only") instead of tappable — the API already rejects those with 403.
- **Verified on the running preview:** `/dashboard` as `system.admin@dreams.local` → 200 and contains `id="god-mode"`, "God mode · owner only", "Add people, manage users", "Add / manage users", the Super Admin console and the task form; `/dashboard` as `rakesh.sharma@dreams.local` (MD) → 200 with "Leadership overview" and **no** god-mode section; `/settings` still 200 with People & access. `npx tsc --noEmit` exit 0; `npx vitest run` 12 files / 201 tests pass. Production build was verified clean in the previous step (exit 0, 89/89 pages); `.next` removed again afterwards to keep the workspace at ~2 MB of source.
- **Not verified:** no browser in this VM, so the embedded manager was not clicked through visually — the client component is the same one already used on Settings, which compiles and serves.

## 2026-12-18 (walkthrough round: leave policy, lead sources, ownership pickers, bulk attendance, chat, access explorer, automation engine)
- **Leave policy (owner-set):** new `src/lib/leave-policy.ts` — one leave kind only (`PAID`): 1 paid leave earned per elapsed month (12/year), unused days carry forward capped at **3**; no other leave types. Approved requests in prior years are rolled forward to compute carry-in. `GET /api/hrms/leaves/balances` and `/api/hrms/self-service` return the single PAID bucket (allowance = accrued + carry-forward, used, remaining) plus the policy; `POST /api/hrms/leaves` refuses any other type, refuses overlapping dates, counts pending requests against the balance and refuses requests above the available days; approval re-syncs the `LeaveBalance` PAID row. Dashboard staff card shows carried-forward days; HRMS and My Workspace leave forms only offer "Paid leave". Legacy leave rows keep counting as paid usage.
- **Lead sources CRUD:** `GET/POST /api/lead-sources`, `PATCH/DELETE /api/lead-sources/[id]` (managers / `settings.*`; duplicate-name guard; delete refused while leads still use the source, rename keeps links). Settings now renders `LeadSourcesManager` (add, inline rename, delete, lead counts). Lead form: Source is a dropdown of sources (+ "Other…" to type a new one).
- **Ownership pickers:** `canAssignWork = isManagerRole || Team Leader` in rbac; `/api/users/options` returns `canAssign`. **Create lead** has an "Assign to (owner)" select (API validates: non-managers may only create for themselves; assignee must be active). **Case detail** header has an owner select when the user can assign (PATCH `/api/cases/[id]` validates the same rule). **Workspace quick-create** has an "Assign to" select for managers/Team Leaders and lists "for <name>" on tasks.
- **Bulk attendance:** `POST /api/hrms/attendance/bulk` {date, rows[{employeeId,status}]} and `POST /api/academy/attendance/bulk` {batchId, date, rows[{enrollmentId,status}]}; existing record for that person + day is updated, new one created, one audit row per save; HRMS scope rules unchanged (nobody marks their own attendance, Team Leaders only their team/department). `GET` on both attendance routes accepts `?date=` (and `?batchId=` for academy) to pre-fill the day. New `BulkAttendanceGrid` component (Present / Absent / Late / Half day / Leave pills, mark-all, clear, "Save attendance (N)") mounted as a "Bulk attendance" card in HRMS (all employees in scope) and Academy (all students of the chosen batch).
- **Messages → chat (DM + groups):** additive migration `20261218130000_chat_conversations` (`Conversation`, `ConversationMember`, `ChatMessage`); old `InternalMessage` table/API left untouched. New `/api/messages/conversations` (list mine, `?all=1` Super Admin only, create DIRECT with `directKey` dedupe, create GROUP) and `/api/messages/conversations/[id]` (GET thread — members advance their read marker; POST message → notifications for other members; PATCH add members to a group). New WhatsApp/Slack-style `/messages` page: chat list with unread badges and last-message previews, thread with bubbles and auto-poll (5s), new chat / new group panels, mobile back button, deep link `/messages?c=<id>`. Claims of "safe and encrypted" messaging removed from the UI — it is internal chat, not end-to-end encrypted.
- **Owner (Super Admin) read-all, discreet:** only Super Admin sees an "All chats" tab (and can call `?all=1`, others get 403). Opening a conversation they are not a member of returns the thread read-only: no membership row, no read marker change, no posting (403), no report to participants, and no entry in the shared audit log.
- **Desktop notifications (always on):** `DesktopNotifications` mounted in the app shell — requests browser notification permission, polls unread notifications every 8s, pops a desktop notification for anything that arrives while a tab is open (chat messages link to `/messages?c=<id>`), and has no off switch. Works only while a Dreamz OS tab is open; if the browser permission is denied or unsupported, nothing can override that.
- **Employee access explorer:** top of `UserAdmin` — pick an employee from a dropdown to open their access editor (roles, "via role" permissions, direct grants, save) in one place; the table button is now "Edit access".
- **Automation engine page rebuilt:** immediate skeleton while loading, per-rule **Run now / Dry run / Approve & run** (rules with "Approval required"), Enable/Disable, Require approval toggle, editable numeric settings (days overdue, stale days), readable result cards instead of raw JSON, and a human-readable execution history. Live check: page 200, 6 rules returned, 0 logs, for Super Admin.
- **Section switching speed:** `src/app/(app)/loading.tsx` skeleton for instant feedback; page-flip overlay cut from 1.05–1.35s to ~0.42–0.52s; `.page-content-settle` from 0.9s to 0.22s with reduced-motion opt-out. (Dev-mode first-visit compile still adds a delay; production build is the real measure.)
- **Verified live on the preview:** lead sources add/rename/delete (admin) and 403 for Priya; chat DM dedupe, unread before/after opening, group without the owner visible only via `?all=1`, owner read-only + 403 on post, MD 403 on `?all=1`, non-member 404 on a DM; leave balances show 12 accrued + up to 3 carry; CASUAL refused; overlap 409; over-balance refused; bulk attendance 2 created then 1 updated/0 created and `?date=` read-back; Priya 403 on HRMS bulk. Test rows cleaned from the DB.
- **Checks:** `npx tsc --noEmit` exit 0; `npx vitest run` 13 files / 206 tests pass (added `leave-policy.test.ts`, updated balances test to the PAID policy, added a PAID-only/over-balance integration test; attendance GET tests now pass a Request).
- **Not done / not verified:** APK could not be built (no JDK / Gradle / Android SDK in this VM) — `android-call-tracker/` source only; no browser here, so the chat layout, bulk-attendance pills, access explorer and automation cards were verified through HTML/API only; external Slack connection not built (recommendation: use the built-in chat; a Slack bridge would need a Slack app + bot token and admin OAuth).

## 2026-12-18 (evening: self attendance with office hours; Meta/Google lead intake + WhatsApp + AI qualification calls)
### Self attendance (employee marks themselves present)
- **Policy (`src/lib/attendance-policy.ts`, unit tested):** IST office hours 9:00 AM–5:30 PM Mon–Sat; arrive any time 9:00–9:45 AM, leave any time 5:00–5:45 PM. Full day = **8h in office including 40 min lunch + 20 min break = 7h net work**. Lunch and break are each marked twice (start + end). `evaluateDay()` returns span/net/shortfalls, late-by (after 9:45), left-early (before 5:00 PM), allowance overruns and a status: `PRESENT` (on time + 8h span + 7h net), `LATE` (arrived after 9:45, even if hours complete), `HALF_DAY` (short span or short net).
- **Schema (additive migration `20261218140000_attendance_self_punch`):** `AttendanceRecord.checkInAt, checkOutAt, lunchMinutes, breakMinutes, workedMinutes, source` + index `(employeeId, date)`. HR-marked rows stay NULL; existing rows untouched.
- **API `GET/POST /api/hrms/attendance/self`:** always the signed-in user's own linked employee (body never names an employee). GET returns today's state (IST day), lunch/break buckets from `BreakRecord` (LUNCH vs BREAK; open sessions counted up to now), evaluation and policy. POST actions: `IN`, `OUT`, `LUNCH_START`, `LUNCH_END`, `BREAK_START`, `BREAK_END` → 400 before check-in / no open session, 409 on duplicate check-in/out or when lunch/break allowance is used up or another session is running. `OUT` computes status + `workedMinutes`; audit entries written for each self action.
- **UI:** `SelfAttendance` (`src/components/self-attendance.tsx`) — full card in My Workspace (timers, 6-point full-day checklist, lunch/break marks table) and compact strip at the top of Workspace. HRMS attendance table gained an "In · Out · Net work" column.
- **Verified live:** Priya self flow end-to-end (OUT/LUNCH before IN 400, IN → LUNCH_START → double start 409 → LUNCH_END → BREAK_START → BREAK_END → OUT → status LATE as expected outside the 9:45 window, later marks 409, unknown action 400). Test rows removed. Note: worked minutes are derived from real server timestamps (IST), so a sub-minute test lunch shows 0m.

### Lead intake from Meta / Google, WhatsApp message and AI qualification call on new leads
- **Schema (additive migration `20261218150000_lead_intake_ai_calls`):** `Lead.aiQualified (default false), aiIntent, aiSummary, aiRequirements, aiCallStatus, aiUpdatedAt`; `LeadIntakeEvent` (provider, externalId unique pair, status, detail, leadId, payload, createdAt); `AiCallRequest` (leadId, phone, status QUEUED|NOT_CONFIGURED|DISPATCHED|COMPLETED|FAILED, provider, externalId, summary, requirements, intent, score, qualified, recordingUrl, transcript, durationSeconds, error, autoQualify, timestamps). No new npm deps.
- **Webhooks:** `GET/POST /api/integrations/leads/meta` — verification handshake (`META_VERIFY_TOKEN`) and `X-Hub-Signature-256` check (`META_APP_SECRET`); answers come from `field_data` or, when only a leadgen_id is sent, from the Graph API with `META_PAGE_ACCESS_TOKEN`; without the token the event is stored as `NEEDS_CREDENTIALS` (nothing invented). `POST /api/integrations/leads/google` — form-encoded (or JSON) Google lead form post, `google_key` must equal `GOOGLE_ADS_LEAD_FORM_KEY`, returns 200 `OK`. Both return 503 until their server variables are set.
- **Intake (`src/lib/lead-intake.ts`):** pure parsers for Meta `field_data` and Google `user_column_data` (bracketed form fields + JSON), phone normalisation, person dedupe by phone/email, source auto-created (`Meta Lead Ads`, `Google Ads Lead Forms`), `externalRef = meta:<id> | google:<id>` guarantees one lead per provider lead id, `LeadIntakeEvent` trace (IMPORTED / DUPLICATE / FAILED / NEEDS_CREDENTIALS), audit entry, then `onLeadCreated()`. Default vertical `LEAD_INTAKE_VERTICAL` (GENERAL), optional default owner `LEAD_INTAKE_OWNER_EMAIL`; otherwise unassigned.
- **Automations (off by default, `trigger: 'event'`):** `new_lead_whatsapp` (message text with {name}/{service}, optional approved template name + language) and `new_lead_ai_call` (autoQualify). Fired by `onLeadCreated()` from lead intake **and** `POST /api/leads`; the Automations page "Run now / Dry run" for these rules applies them to leads created in the last 24 h that have not had the action (dedupe via `AUTOMATION_RUN` audit entity `ruleId:leadId` / existing AiCallRequest). Automations page now edits string settings too (message, template name/language) and says "action(s)" instead of "notification(s)".
- **WhatsApp (`src/lib/whatsapp.ts`):** official WhatsApp Business Platform (Cloud API) text or template send; needs `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`; without them the rule reports "not configured" and logs nothing (no fake sends). Plain text only delivers inside WhatsApp's 24-hour service window → use an approved template for first contact.
- **AI calls (`src/lib/ai-call.ts`):** `requestAiCall(leadId)` creates the request and POSTs it to `AI_CALL_PROVIDER_URL` with `AI_CALL_API_KEY` (generic contract incl. callbackUrl); without a provider it is stored as `NOT_CONFIGURED` with the missing variable names. `POST /api/integrations/ai-call/callback` (secret `AI_CALL_WEBHOOK_SECRET` via `x-ai-call-secret`/`x-webhook-secret`/`?secret=`, 503 unset, 401 wrong, 404 unknown request, http(s) recording URL only) → `applyAiCallResult()` stores summary/requirements/intent/score/qualified/recordingUrl/transcript/duration on the request and lead, adds a `CALL` Interaction remark (lead timeline), notifies the lead owner, and moves `NEW`/`CONTACTED` leads to `QUALIFIED` when qualified and autoQualify is on (CONVERTED/LOST never touched). `deriveQualified`: explicit flag → score ≥ 60 → hot intent.
- **UI:** Lead detail has an "AI qualification call" card (badges, intent, score, AI summary, requirements, "Play call recording" link, transcript, NOT_CONFIGURED/DISPATCHED/FAILED explanations); Leads list shows an "AI qualified" badge next to the status select; Settings has "Lead intake — Meta & Google" (`LeadIntakeManager`, `GET /api/integrations/leads` for admins): webhook URLs, which server variables are set (booleans only), recent form submissions and recent AI calls.
- **Env names added to `.env` as empty placeholders:** `GOOGLE_ADS_LEAD_FORM_KEY`, `AI_CALL_PROVIDER_URL`, `AI_CALL_API_KEY`, `AI_CALL_WEBHOOK_SECRET` (`META_*`, `WHATSAPP_*` already existed). Additions: `src/lib/webhook-auth.ts` (timing-safe compare, Meta signature).
- **Verified live (temporary local dummy values, then removed):** integration status admin-only (Priya 403); Google wrong key 401, valid → 200 OK → lead created (source Google Ads Lead Forms, phone normalised, notes, event IMPORTED); repeat delivery → still one lead; Meta handshake wrong/right token 403/200, bad signature 401, signed id-only → NEEDS_CREDENTIALS; enabled both event rules → second Google lead created an AI call request NOT_CONFIGURED (WhatsApp not configured → nothing logged); callback wrong secret 401, right secret → COMPLETED, summary/requirements/intent/score/recording stored, lead moved to QUALIFIED with the CALL remark; dry runs report "would be processed"; after cleanup + `.env` restore the endpoints answer 503 and rules are disabled again.
- **Checks:** `npx tsc --noEmit` exit 0; `npx vitest run` 16 files / 236 tests pass (new `lead-intake.test.ts` 9 tests, `lead-intake.integration.test.ts` 8 DB-backed tests; `security.test.ts` allowlists the three signature/secret-verified webhook routes).
