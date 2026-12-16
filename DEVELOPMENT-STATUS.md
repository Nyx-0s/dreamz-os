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
