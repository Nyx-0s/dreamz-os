# Dreamz OS — Implementation Plan

## Phase 0 - Discovery/Audit (blocked by external inputs)
- [ ] Dora CRM audit (exports/schema/API/screens/roles) - BLOCKED: no access
- [ ] Current workflow mapping per vertical - BLOCKED: needs business input
- [ ] Infra Solutions service/workflow discovery - BLOCKED: needs business input
- [ ] Data retention/privacy legal review - BLOCKED: needs business/legal input
- [ ] KPI/report sign-off - BLOCKED: needs management input

## Phase 1 - Foundation (IN PROGRESS)
- [x] Repo initialized, docs created
- [ ] Next.js + TS + Prisma scaffold
- [ ] Docker Compose Postgres
- [ ] DB schema/migrations
- [ ] Auth (NextAuth credentials)
- [ ] RBAC server-side enforcement
- [ ] Audit log service
- [ ] Document storage adapter + access log
- [ ] Seed synthetic data
- [ ] Base UI shell + navigation

## Phase 2 - Core CRM + Pipelines
- [ ] Person/Lead/Source/Campaign CRUD API + UI
- [ ] Dedupe detection + merge
- [ ] Configurable pipeline engine
- [ ] Case records + stage history
- [ ] Tasks/follow-ups/appointments
- [ ] Interaction/communication history
- [ ] Website lead capture endpoint
- [ ] Dora CSV import adapter (stub/mappable)

## Phase 3 - Vertical Modules
- [ ] Immigration (country/visa category/eligibility/application/milestones/appointments/outcome)
- [ ] Language Academy (courses/batches/schedules/enrollment/attendance/fees/mocks/performance)
- [ ] MBBS Abroad (preferences/university applications/offers/milestones/visa/enrollment)
- [ ] Education (counselling/preferences/applications/docs/follow-ups/conversion)
- [ ] Infra Solutions (configurable case/requirements/proposal/engagement - no solar assumptions)
- [ ] Foundation (beneficiaries/programs/activities/volunteers/donations/reports)

## Phase 4 - HRMS
- [ ] Employee profiles/departments/reporting
- [ ] Attendance
- [ ] Leave requests/approvals/balances
- [ ] Employee documents/offers/NDAs/policies
- [ ] Payroll records (cash/bank), payroll runs/items
- [ ] Performance/tasks/approvals

## Phase 5 - Dashboards, Integrations, Hardening
- [ ] MD/department/counsellor/employee dashboards (real data)
- [ ] Reports (conversion, follow-ups, pipeline, revenue/collections, enrollment, productivity)
- [ ] Google Sheets adapter
- [ ] Google Drive adapter
- [ ] WhatsApp Business adapter
- [ ] Email notifications
- [ ] Security hardening + tests + backup/restore docs
- [ ] UAT/deployment docs

## Acceptance criteria (final)
- Working auth + role-based portals
- All 6 verticals operational
- Centralized CRM operational
- HRMS operational
- DB persistence (no static/fake data)
- Integrations/adapters functional or credential-blocked with stubs
- Automated tests passing
- Security verification documented
- Deployment docs complete
