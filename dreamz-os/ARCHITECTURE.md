# Dreamz OS — Architecture

**Status:** Accepted implementation baseline (v1). Living document.
**Date:** 2026-12-12
**Product:** Internal operating system and CRM for Dreamz Power, Rohtak.

## 1. Confirmed vs Assumptions
- **Confirmed:** Dreamz Power is an immigration, education & consultancy business (NOT solar/EPC). Six verticals: Immigration, Language Academy, MBBS Abroad, Education, Infra Solutions, Foundation. Centralized CRM + company-wide HRMS + dashboards + integrations. Configurable pipelines per vertical. Privacy controls for passports/IDs/financial/student records. Integrations: Dora (audit before replacement), Google Sheets, Google Drive, WhatsApp Business Platform, website lead capture, email/notifications. Retain modular monolith, PostgreSQL, API-first, RBAC, audit logging, backup strategy, integration patterns.
- **Assumptions (reversible):** single-tenant deployment for one company with branch/department scoping; Next.js App Router modular monolith; local/S3-compatible document storage; cash/bank/manual payment recording; WhatsApp/Sheets/Drive/Dora adapters stubbed until credentials/exports provided; Infra Solutions service catalog configurable pending business verification.

## 2. Architecture
- **Style:** Modular monolith, API-first.
- **UI:** Next.js 14 App Router (React/TypeScript), server-rendered pages + client components.
- **API:** Route handlers under `src/app/api/*` (REST/JSON), server actions for internal mutations where appropriate. All business logic in `src/modules/*`.
- **DB:** PostgreSQL 16 via Prisma.
- **Auth:** NextAuth credentials provider, JWT sessions, bcrypt password hashes.
- **RBAC:** Server-side permission checks (`resource.action`) + role/department scope. Enforced in API/service layer (not UI-only).
- **Audit:** Append-only `AuditLog` records for auth, mutations, sensitive reads/exports, permission changes.
- **Documents:** Metadata in DB; files in local `.data/uploads` (dev) behind storage adapter interface (S3/Drive later). Access logged.
- **Sensitive data:** Passport/ID/bank numbers encrypted at app layer (AES-256-GCM) using `DATA_ENCRYPTION_KEY`; masked in responses by default.
- **Integrations:** Outbox/event table + adapter interfaces (`src/modules/integrations/*`). Dora = import/migration adapter (CSV/JSON) only until access granted.
- **Background jobs:** in-process queue abstraction initially; Redis/BullMQ-ready interface.

## 3. Module boundaries
- `modules/auth` - auth, sessions, password.
- `modules/rbac` - roles, permissions, policy checks.
- `modules/crm` - people, leads, sources, campaigns, interactions, tasks, dedupe.
- `modules/pipelines` - configurable pipelines/stages/transitions/case records.
- `modules/immigration` - immigration cases, eligibility, applications, milestones.
- `modules/academy` - courses, batches, enrollments, attendance, assessments, fees.
- `modules/mbbs` - MBBS cases, university prefs/applications, offers, milestones.
- `modules/education` - education cases, applications, follow-ups, enrollment.
- `modules/infra` - configurable infra cases/requirements/proposals (no solar assumptions).
- `modules/foundation` - beneficiaries, programs, volunteers, donations.
- `modules/hrms` - employees, departments, attendance, leave, documents, payroll records.
- `modules/documents` - upload, metadata, access log, storage adapter.
- `modules/finance` - charges, payments (cash/bank), receipts/allocations.
- `modules/notifications` - templates, outbox, email/WhatsApp adapters.
- `modules/reports` - dashboard aggregations.
- `modules/integrations` - Dora/Sheets/Drive/WhatsApp/Website adapters.
- `modules/audit` - audit writer/query.

## 4. Data model (summary)
Core: OrganizationUnit, User, Role, Permission, UserRole, Person, Lead, LeadSource, Campaign, Interaction, Task, Appointment, Pipeline, PipelineStage, PipelineTransition, CaseRecord, CaseStageHistory, Document, DocumentLink, DocumentAccessLog, AuditLog, OutboxEvent, Notification.
Verticals: ImmigrationCase, VisaApplication, EligibilityAssessment, ApplicationMilestone; Course, Batch, BatchSchedule, Enrollment, AttendanceRecord, AssessmentResult; MbbsCase, UniversityPreference, UniversityApplication, OfferLetter; EducationCase, AdmissionApplication; InfraCase, InfraRequirement, Proposal; Beneficiary, Program, ProgramActivity, Volunteer, VolunteerAssignment, Donation.
HRMS/Finance: Employee, Attendance, LeaveRequest, LeaveBalance, EmployeeDocument, Policy, PolicyAcknowledgement, PayrollRun, PayrollItem, PayrollPayment, Charge, Payment, PaymentAllocation.
All key tables include id(UUID), orgUnitId(optional), createdAt/By, updatedAt/By, deletedAt (soft delete), externalRef.

## 5. Security (see SECURITY.md)
RBAC server-side, audit logging, encrypted sensitive fields, masked responses, private document storage, validation (Zod), secure sessions, backup/restore guidance.

## 6. Deployment
Dev: Docker Compose (Postgres) + Next.js. Prod target: containerized app + managed Postgres + object storage + env secrets (documented in README/SECURITY).

## 7. Key decisions
- Next.js chosen for fast full-stack modular monolith delivery (API routes + UI). Reversible.
- Prisma for schema/migrations/type-safe DB access.
- Credentials auth for internal system; SSO adapter can be added.
- Local file storage adapter for dev; interface supports S3/Drive.
- Dora migration via CSV import adapter; no direct API assumed.
- Infra Solutions kept generic/configurable.
