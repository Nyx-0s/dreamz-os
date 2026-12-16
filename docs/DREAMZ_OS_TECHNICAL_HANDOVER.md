# DREAMZ OS — Technical Handover & AI Integration Audit

**Date:** 2026-12-16  
**Repository:** `C:\AI-Workspace\dreamz-os` (git repo; remote `origin https://github.com/Nyx-0s/dreamz-os.git`)  
**Branch/HEAD:** `master` @ `72a0837` (local also contains unpushed `9f3490f`; working tree has modified `package.json` and `package-lock.json` from nodemailer install)  
**Audit mode:** Read-only inspection + safe checks only. No existing source files modified/refactored/deleted; no dependencies installed; no DB/schema changes; no destructive tests.

## 1. Executive Technical Summary

Dreamz OS is a modular-monolith Next.js 14 (App Router) internal CRM/operations system for Dreamz Power (Rohtak) with PostgreSQL/Prisma, NextAuth credentials auth, server-side RBAC helpers, audit logging, local/private file storage with an optional Google Drive adapter, and DB-backed modules across CRM/leads/cases, immigration/academy/MBBS/education/infra/foundation vertical records, HRMS self-service, finance, documents, reports, automations, internal messaging/breaks, and call-log ingestion. The codebase is functional in key slices and passes the current automated test suite and TypeScript check (verified in this audit), but it is **not production-complete**: RBAC/ownership coverage is partial and uneven across modules, there is no middleware/rate limiting/SSO/MFA, integrations are mostly config-gated adapters/stubs without live end-to-end verification, deployment is not live on `os.dreamzpower.com`, and several workflows are operational but not exhaustively hardened (HRMS/finance/docs/reports scoping, users/admin controls, backup/restore on real host, E2E execution).

**Current project completion (practical):** ~55-65% for an "enterprise-grade, all-6-verticals complete" target; ~70-80% for a secure internal MVP foundation. Core CRM/HRMS/finance/call-tracking slices are real and DB-backed; production hardening, full workflow completeness, live integrations, and deployment remain.

## 2. Complete Repository Structure (excluding generated/dependency caches)

```text
.
├── .env.example
├── .gitignore
├── ARCHITECTURE.md
├── DEPLOYMENT-RUNBOOK.md
├── DEVELOPMENT-STATUS.md
├── IMPLEMENTATION-PLAN.md
├── README.md
├── SECURITY.md
├── android-call-tracker/
│   ├── README.md
│   ├── build.gradle.kts
│   ├── settings.gradle.kts
│   └── app/
│       ├── build.gradle.kts
│       └── src/main/
│           ├── AndroidManifest.xml
│           ├── java/com/dreamz/calltracker/MainActivity.kt
│           ├── java/com/dreamz/calltracker/SyncWorker.kt
│           ├── res/layout/activity_main.xml
│           └── res/values/strings.xml
├── docker-compose.yml
├── e2e/
│   └── critical.spec.ts
├── next-env.d.ts
├── next.config.js
├── package.json
├── package-lock.json
├── playwright.config.ts
├── postcss.config.js
├── prisma/
│   ├── schema.prisma
│   ├── seed.ts
│   └── migrations/
│       ├── migration_lock.toml
│       ├── 20261212051227_init/migration.sql
│       ├── 20261212054444_immigration_checklist/migration.sql
│       ├── 20261214083906_add_call_tracking/migration.sql
│       ├── 20261214100058_automation_rule_settings/migration.sql
│       └── 20261215092922_breaks_and_messages/migration.sql
├── src/
│   ├── app/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   ├── page.tsx
│   │   ├── login/page.tsx
│   │   ├── (app)/
│   │   │   ├── layout.tsx
│   │   │   ├── academy/page.tsx
│   │   │   ├── calls/page.tsx
│   │   │   ├── cases/[id]/page.tsx
│   │   │   ├── dashboard/page.tsx
│   │   │   ├── dedupe/page.tsx
│   │   │   ├── documents/page.tsx
│   │   │   ├── education/page.tsx
│   │   │   ├── finance/page.tsx
│   │   │   ├── foundation/page.tsx
│   │   │   ├── hrms/page.tsx
│   │   │   ├── immigration/page.tsx
│   │   │   ├── infra/page.tsx
│   │   │   ├── leads/page.tsx
│   │   │   ├── leads/[id]/page.tsx
│   │   │   ├── mbbs/page.tsx
│   │   │   ├── messages/page.tsx
│   │   │   ├── my-workspace/page.tsx
│   │   │   ├── pipelines/page.tsx
│   │   │   ├── reports/page.tsx
│   │   │   ├── settings/page.tsx
│   │   │   └── settings/automations/page.tsx
│   │   └── api/   (92 route.ts handlers; see inventory below)
│   ├── components/
│   │   ├── app-shell.tsx
│   │   ├── background-scene.tsx
│   │   ├── mbbs-education-panel.tsx
│   │   ├── page-flip.tsx
│   │   ├── providers.tsx
│   │   ├── tilt-3d.tsx
│   │   └── vertical-cases.tsx
│   ├── lib/
│   │   ├── api.ts
│   │   ├── api-rbac.integration.test.ts
│   │   ├── audit.ts
│   │   ├── auth.ts
│   │   ├── automation.ts
│   │   ├── call-device-auth.ts
│   │   ├── calls.integration.test.ts
│   │   ├── crypto.test.ts
│   │   ├── crypto.ts
│   │   ├── drive-storage.ts
│   │   ├── prisma.ts
│   │   ├── rbac.test.ts
│   │   ├── rbac.ts
│   │   ├── security.test.ts
│   │   └── storage.ts
│   └── types/next-auth.d.ts
├── tailwind.config.js
├── tsconfig.json
└── vitest.config.ts
```

**Observed generated/local folders present (not audited as source):** `.next/`, `node_modules/`, `.data/` (local private storage), `backups/`, `tsconfig.tsbuildinfo`. `.env` exists locally (gitignored; contents not inspected/reported).

## 3. Verified Technology Stack & Versions

| Area | Evidence | Version / detail |
|---|---|---|
| Runtime (declared) | README | Node.js 20+ |
| Framework | package.json | Next.js `14.2.18` (App Router) |
| Language | package.json / tsconfig.json | TypeScript `^5.7.2`, strict mode, `noEmit` |
| UI | package.json | React `^18.3.1`, React DOM `^18.3.1`, Tailwind `^3.4.15`, PostCSS/Autoprefixer |
| Auth | package.json / src/lib/auth.ts | next-auth `^4.24.10`, `@auth/prisma-adapter` `^2.7.4` (dependency present), credentials provider + JWT session |
| DB/ORM | package.json / prisma/schema.prisma | Prisma Client/CLI `^5.22.0`, PostgreSQL datasource |
| DB runtime | docker-compose.yml | `postgres:16-alpine`, container `dreamz-os-postgres`, db `dreamz_os`, port 5432 |
| Validation | package.json / routes | Zod `^3.23.8` |
| Password hashing | package.json / src/lib/auth.ts | bcryptjs `^2.4.3` |
| Dates | package.json | date-fns `^4.1.0` |
| Email transport dep | package.json / lock (local modified) | nodemailer `^7.0.13` present; no complete SMTP send adapter flow audited in app routes |
| Tests | package.json / vitest.config.ts | Vitest `^2.1.6` |
| E2E scaffold | playwright.config.ts / e2e/ | Playwright config present (`@playwright/test` not in package.json dependencies; e2e not executed) |
| Android scaffold | android-call-tracker/* | Gradle/Kotlin Android app source (not built) |

## 4. Architecture (Verified)

### Frontend
- Next.js App Router pages under `src/app/(app)/*` (23 page files) plus login/root layout.
- Shared UI shell/components: `app-shell.tsx`, `page-flip.tsx`, `background-scene.tsx`, `tilt-3d.tsx`, `providers.tsx`, vertical panels.
- Styling via Tailwind + `globals.css`.

### Backend/API
- Route handlers under `src/app/api/**/route.ts` (92 route files). No separate backend service.
- Common response helpers: `src/lib/api.ts` (`ok/bad/handleApiError` maps `UNAUTHORIZED`->401, `FORBIDDEN`->403).
- Prisma singleton: `src/lib/prisma.ts`.
- No API versioning layer; no OpenAPI spec found.

### Auth & Authorization
- NextAuth credentials (`src/lib/auth.ts`): email/password lookup, bcrypt compare, active-user check, loads roles/permissions via `getUserWithAccess`.
- Session strategy JWT; session carries `id/roles/permissions`.
- RBAC (`src/lib/rbac.ts`): `requireUser/requirePermission/hasPermission`; Super Admin bypass; wildcard scope support (`crm.*`, `*`); manager-role check (`Super Admin, MD, Operations Manager, Department Head, HR Manager, Finance`); owner-scope helpers (`canAccessOwnedRecord/assertRecordAccess/ownedWhere`).
- **No `middleware.ts` found**. Route-level guards are used per handler.
- Device-token auth for call ingestion: `src/lib/call-device-auth.ts` (Bearer token, SHA-256 hash, active/non-revoked device lookup, lastSeen update).

### Data/Storage
- PostgreSQL via Prisma schema (single schema, 5 migrations). 
- File storage: local private `.data/uploads` by default (`src/lib/storage.ts`); optional Drive-aware async path (`src/lib/drive-storage.ts`) when `GOOGLE_DRIVE_MODE=enabled` and OAuth refresh token configured.
- Sensitive field crypto: AES-256-GCM in `src/lib/crypto.ts` using `DATA_ENCRYPTION_KEY`.

### Audit/Automation/Integrations
- Audit log helper: `src/lib/audit.ts` writes `AuditLog` records (best-effort, catches errors).
- Automation engine: `src/lib/automation.ts` (in-code rule definitions + persisted settings in `AutomationRuleSetting`; schedule-driven rule execution creates in-app notifications and `AuditLog` dedupe/run records; approval gate supported).
- Integrations present as adapters/endpoints/config: Meta lead webhook (`/api/integrations/meta/leads`), Google Drive storage adapter, call-ingest device APIs, diagnostics endpoint. WhatsApp/Sheets/Dora are represented in env/schema/docs as config/stubs/placeholders; no full production adapter flow verified.

### Background Jobs / Queues
- No dedicated queue/worker process (no BullMQ/Redis/cron worker found).
- `OutboxEvent` model exists but no active processor audited.
- Automation can be run via API endpoints (`/api/automations/run`, `/api/automations/scheduler`) and rule settings; scheduler endpoint supports secret header per docs/code. No host cron config in repo.

## 5. Database Audit

### Models / Entities (Prisma)
- **Org/RBAC/Auth:** `OrganizationUnit`, `User`, `Role`, `Permission`, `RolePermission`, `UserRole`, `AuditLog`, `Notification`, `OutboxEvent`, `IntegrationSyncRecord`.
- **CRM/Core:** `Person`, `LeadSource`, `Campaign`, `Lead`, `Interaction`, `Task`, `Appointment`, `Pipeline`, `PipelineStage`, `CaseRecord`, `CaseStageHistory`, `Document`, `DocumentLink`, `DocumentAccessLog`, `DocumentChecklistItem`.
- **Immigration:** `ImmigrationCase`, `EligibilityAssessment`, `VisaApplication`, `ApplicationMilestone` (also linked to MBBS/Case).
- **MBBS/Education:** `MbbsCase`, `EducationCase`, `UniversityPreference`, `UniversityApplication`, `OfferLetter`.
- **Language Academy:** `Course`, `Batch`, `BatchSchedule`, `Enrollment`, `AttendanceRecord`, `AssessmentResult`.
- **Infra:** `InfraCase`, `InfraRequirement`, `Proposal`.
- **Foundation:** `Beneficiary`, `Program`, `ProgramActivity`, `BeneficiarySupport`, `Volunteer`, `VolunteerAssignment`, `Donation`.
- **HRMS:** `Employee`, `LeaveRequest`, `LeaveBalance`, `EmployeeDocument`, `Policy`, `PolicyAcknowledgement`, `PayrollRun`, `PayrollItem`, `PayrollPayment`, `PerformanceReview`, `BreakRecord`.
- **Finance:** `Charge`, `Payment`, `PaymentAllocation`.
- **Call tracking:** `EmployeeDevice`, `CallLog`.
- **Messaging/Automation:** `InternalMessage`, `AutomationRuleSetting`.

### Relationships / Keys (selected, verified)
- User has roles/permissions (M:N), optional org unit, optional employee profile, owns leads/cases, creates/assigned tasks, interactions, notifications, messages, devices issued, automation settings updated.
- Person is central party linked to leads, cases, enrollments, documents, beneficiary/volunteer, etc.; indexes on phone/email/externalRef.
- Lead belongs to Person (+ optional source/campaign/owner/orgUnit), has interactions/tasks/cases; indexed by vertical/status/owner/externalRef.
- CaseRecord belongs to pipeline/current stage/person/optional lead/owner/orgUnit; has stage history, interactions/tasks/appointments/documents/milestones/checklist; one-to-one vertical detail records (immigration/mbbs/education/infra).
- CaseStageHistory links case and from/to stages.
- PaymentAllocation joins Payment and Charge (M:N with amount). PayrollPayment belongs to PayrollItem/Run chain.
- EmployeeDevice belongs to Employee and optional issuer User; CallLog belongs to Employee and optional Device; unique `(deviceId, externalId)` for ingest dedupe.
- InternalMessage sender/recipient User FKs; BreakRecord belongs to Employee.
- AuditLog stores actor/action/entity/before/after JSON; indexes on entity and createdAt.

### RBAC Implementation (DB + code)
- DB: Role/Permission/RolePermission/UserRole.
- Seed creates permissions including `crm.*`, `pipelines.*`, verticals, `hrms.*`, `finance.*`, `documents.*`, `reports.*`, `settings.*`, `admin.*`, `calls.*`, `calls.read`, `calls.manage`; roles Super Admin/MD/Counsellor/HR Manager/Finance/Faculty/Front Desk.
- Code: `hasPermission` allows Super Admin, exact permission, or scope wildcard. `isManagerRole` hardcodes manager names including some not seeded (Operations Manager, Department Head, CEO not seeded). Mismatch risk: real roles/policy may diverge from seeded roles.

### Existing fields supportive of AI integration
- **Identity/contact:** Person names/email/phone/alt phone/city/state/country/nationality/tags/notes/externalRef.
- **Lead intelligence:** vertical, status, score, interestedService, notes, nextFollowUpAt, convertedAt, source/campaign/owner/orgUnit, timestamps.
- **Activity signals:** Interaction type/direction/subject/content/occurredAt; Task status/priority/due/completed; Appointment type/status/time.
- **Pipeline/case:** Case status/priority/stage history reasons/timestamps, current stage, vertical-specific detail tables (visa/eligibility/milestones/offers/preferences).
- **Communications/calls:** CallLog direction/phone/contactName/startedAt/duration/status/notes/metadata; InternalMessage subject/body/readAt.
- **HRMS:** attendance/break/leave/payroll/performance review data.
- **Finance:** charges/payments/allocations/status/mode/reference/notes.
- **Documents:** metadata, sensitivity, links to person/case/entity, access logs.
- **Audit/ops:** AuditLog before/after JSON, Notification meta, OutboxEvent payload/status, IntegrationSyncRecord payload/status.

### Prisma Schema (actual, as inspected)
```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum UserStatus { ACTIVE INACTIVE }
enum LeadStatus { NEW CONTACTED QUALIFIED CONVERTED LOST ARCHIVED }
enum CaseStatus { OPEN IN_PROGRESS ON_HOLD COMPLETED CANCELLED }
enum TaskStatus { OPEN IN_PROGRESS DONE CANCELLED }
enum PaymentMode { CASH BANK ONLINE CHEQUE OTHER }
enum PaymentStatus { PENDING RECEIVED FAILED REFUNDED }
enum AttendanceStatus { PRESENT ABSENT LATE HALF_DAY LEAVE }
enum LeaveStatus { PENDING APPROVED REJECTED CANCELLED }
enum DocumentSensitivity { NORMAL SENSITIVE }
enum DonationStatus { PLEDGED RECEIVED CANCELLED }

model OrganizationUnit { id String @id @default(uuid()) name String type String parentId String? parent OrganizationUnit? @relation("OrgTree", fields: [parentId], references: [id]) children OrganizationUnit[] @relation("OrgTree") users User[] leads Lead[] cases CaseRecord[] employees Employee[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model User { id String @id @default(uuid()) email String @unique name String passwordHash String status UserStatus @default(ACTIVE) orgUnitId String? orgUnit OrganizationUnit? @relation(fields: [orgUnitId], references: [id]) employee Employee? roles UserRole[] ownedLeads Lead[] @relation("LeadOwner") ownedCases CaseRecord[] @relation("CaseOwner") assignedTasks Task[] @relation("TaskAssignee") createdTasks Task[] @relation("TaskCreator") interactions Interaction[] auditLogs AuditLog[] @relation("AuditActor") notifications Notification[] issuedDevices EmployeeDevice[] @relation("DeviceIssuedBy") automationRuleSettings AutomationRuleSetting[] @relation("AutomationRuleUpdatedBy") sentMessages InternalMessage[] @relation("MessageSender") receivedMessages InternalMessage[] @relation("MessageRecipient") createdAt DateTime @default(now()) updatedAt DateTime @updatedAt deletedAt DateTime? }
model Role { id String @id @default(uuid()) name String @unique description String? isSystem Boolean @default(false) users UserRole[] permissions RolePermission[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Permission { id String @id @default(uuid()) key String @unique description String? roles RolePermission[] }
model RolePermission { roleId String permissionId String role Role @relation(fields: [roleId], references: [id], onDelete: Cascade) permission Permission @relation(fields: [permissionId], references: [id], onDelete: Cascade) @@id([roleId, permissionId]) }
model UserRole { userId String roleId String user User @relation(fields: [userId], references: [id], onDelete: Cascade) role Role @relation(fields: [roleId], references: [id], onDelete: Cascade) @@id([userId, roleId]) }
model Person { id String @id @default(uuid()) firstName String lastName String? email String? phone String? alternatePhone String? dob DateTime? gender String? nationality String? address String? city String? state String? country String? passportNumberEnc String? passportNumberMasked String? nationalIdEnc String? nationalIdMasked String? tags String[] notes String? externalRef String? leads Lead[] cases CaseRecord[] enrollments Enrollment[] documents DocumentLink[] beneficiary Beneficiary? volunteer Volunteer? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt deletedAt DateTime? @@index([phone]) @@index([email]) @@index([externalRef]) }
model LeadSource { id String @id @default(uuid()) name String @unique leads Lead[] createdAt DateTime @default(now()) }
model Campaign { id String @id @default(uuid()) name String channel String? startDate DateTime? endDate DateTime? notes String? leads Lead[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Lead { id String @id @default(uuid()) personId String person Person @relation(fields: [personId], references: [id]) sourceId String? source LeadSource? @relation(fields: [sourceId], references: [id]) campaignId String? campaign Campaign? @relation(fields: [campaignId], references: [id]) ownerId String? owner User? @relation("LeadOwner", fields: [ownerId], references: [id]) orgUnitId String? orgUnit OrganizationUnit? @relation(fields: [orgUnitId], references: [id]) vertical String status LeadStatus @default(NEW) score Int? interestedService String? notes String? nextFollowUpAt DateTime? convertedAt DateTime? externalRef String? interactions Interaction[] tasks Task[] cases CaseRecord[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt deletedAt DateTime? @@index([vertical, status]) @@index([ownerId]) @@index([externalRef]) }
model Interaction { id String @id @default(uuid()) leadId String? lead Lead? @relation(fields: [leadId], references: [id]) caseId String? case CaseRecord? @relation(fields: [caseId], references: [id]) personId String? userId String? user User? @relation(fields: [userId], references: [id]) type String direction String? subject String? content String? occurredAt DateTime @default(now()) createdAt DateTime @default(now()) }
model Task { id String @id @default(uuid()) title String description String? status TaskStatus @default(OPEN) priority String? dueAt DateTime? completedAt DateTime? leadId String? lead Lead? @relation(fields: [leadId], references: [id]) caseId String? case CaseRecord? @relation(fields: [caseId], references: [id]) assigneeId String? assignee User? @relation("TaskAssignee", fields: [assigneeId], references: [id]) createdById String? createdBy User? @relation("TaskCreator", fields: [createdById], references: [id]) createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Appointment { id String @id @default(uuid()) caseId String? case CaseRecord? @relation(fields: [caseId], references: [id]) personId String? title String type String? startsAt DateTime endsAt DateTime? location String? status String @default("SCHEDULED") notes String? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Pipeline { id String @id @default(uuid()) name String vertical String description String? isActive Boolean @default(true) stages PipelineStage[] cases CaseRecord[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt @@unique([name, vertical]) }
model PipelineStage { id String @id @default(uuid()) pipelineId String pipeline Pipeline @relation(fields: [pipelineId], references: [id], onDelete: Cascade) name String order Int color String? isTerminal Boolean @default(false) isWon Boolean @default(false) isLost Boolean @default(false) slaHours Int? cases CaseRecord[] @relation("CurrentStage") fromHistory CaseStageHistory[] @relation("FromStage") toHistory CaseStageHistory[] @relation("ToStage") createdAt DateTime @default(now()) updatedAt DateTime @updatedAt @@unique([pipelineId, order]) }
model CaseRecord { id String @id @default(uuid()) pipelineId String pipeline Pipeline @relation(fields: [pipelineId], references: [id]) currentStageId String? currentStage PipelineStage? @relation("CurrentStage", fields: [currentStageId], references: [id]) personId String person Person @relation(fields: [personId], references: [id]) leadId String? lead Lead? @relation(fields: [leadId], references: [id]) ownerId String? owner User? @relation("CaseOwner", fields: [ownerId], references: [id]) orgUnitId String? orgUnit OrganizationUnit? @relation(fields: [orgUnitId], references: [id]) vertical String title String status CaseStatus @default(OPEN) priority String? openedAt DateTime @default(now()) closedAt DateTime? notes String? externalRef String? stageHistory CaseStageHistory[] interactions Interaction[] tasks Task[] appointments Appointment[] documents DocumentLink[] milestones ApplicationMilestone[] checklistItems DocumentChecklistItem[] immigration ImmigrationCase? mbbs MbbsCase? education EducationCase? infra InfraCase? charges Charge[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt deletedAt DateTime? @@index([vertical, status]) @@index([ownerId]) }
model CaseStageHistory { id String @id @default(uuid()) caseId String case CaseRecord @relation(fields: [caseId], references: [id], onDelete: Cascade) fromStageId String? fromStage PipelineStage? @relation("FromStage", fields: [fromStageId], references: [id]) toStageId String toStage PipelineStage @relation("ToStage", fields: [toStageId], references: [id]) changedById String? reason String? createdAt DateTime @default(now()) }
model ImmigrationCase { id String @id @default(uuid()) caseRecordId String @unique caseRecord CaseRecord @relation(fields: [caseRecordId], references: [id], onDelete: Cascade) country String? visaCategory String? purpose String? eligibilityStatus String? eligibilityNotes String? passportNumberEnc String? passportExpiry DateTime? applicationStatus String? decisionStatus String? decisionDate DateTime? applications VisaApplication[] assessments EligibilityAssessment[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model EligibilityAssessment { id String @id @default(uuid()) immigrationCaseId String immigrationCase ImmigrationCase @relation(fields: [immigrationCaseId], references: [id], onDelete: Cascade) assessorId String? result String? score Int? notes String? assessedAt DateTime @default(now()) }
model VisaApplication { id String @id @default(uuid()) immigrationCaseId String immigrationCase ImmigrationCase @relation(fields: [immigrationCaseId], references: [id], onDelete: Cascade) applicationNo String? country String? visaCategory String? submittedAt DateTime? status String? notes String? milestones ApplicationMilestone[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model ApplicationMilestone { id String @id @default(uuid()) visaApplicationId String? visaApplication VisaApplication? @relation(fields: [visaApplicationId], references: [id], onDelete: Cascade) mbbsCaseId String? mbbsCase MbbsCase? @relation(fields: [mbbsCaseId], references: [id], onDelete: Cascade) caseId String? case CaseRecord? @relation(fields: [caseId], references: [id], onDelete: Cascade) name String dueDate DateTime? completedAt DateTime? status String @default("PENDING") notes String? }
model MbbsCase { id String @id @default(uuid()) caseRecordId String @unique caseRecord CaseRecord @relation(fields: [caseRecordId], references: [id], onDelete: Cascade) preferredCountry String? preferredUniversity String? intake String? budgetRange String? visaStatus String? enrollmentStatus String? preferences UniversityPreference[] applications UniversityApplication[] milestones ApplicationMilestone[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model UniversityPreference { id String @id @default(uuid()) mbbsCaseId String? mbbsCase MbbsCase? @relation(fields: [mbbsCaseId], references: [id], onDelete: Cascade) educationCaseId String? educationCase EducationCase? @relation(fields: [educationCaseId], references: [id], onDelete: Cascade) country String? university String? course String? priority Int? }
model UniversityApplication { id String @id @default(uuid()) mbbsCaseId String? mbbsCase MbbsCase? @relation(fields: [mbbsCaseId], references: [id], onDelete: Cascade) educationCaseId String? educationCase EducationCase? @relation(fields: [educationCaseId], references: [id], onDelete: Cascade) university String course String? intake String? status String? submittedAt DateTime? offerLetters OfferLetter[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model OfferLetter { id String @id @default(uuid()) applicationId String application UniversityApplication @relation(fields: [applicationId], references: [id], onDelete: Cascade) type String? issuedAt DateTime? receivedAt DateTime? status String? notes String? }
model EducationCase { id String @id @default(uuid()) caseRecordId String @unique caseRecord CaseRecord @relation(fields: [caseRecordId], references: [id], onDelete: Cascade) preferredCountry String? preferredCourse String? intake String? counselingNotes String? enrollmentStatus String? preferences UniversityPreference[] applications UniversityApplication[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Course { id String @id @default(uuid()) name String category String description String? durationWeeks Int? feeAmount Decimal? @db.Decimal(12, 2) isActive Boolean @default(true) batches Batch[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Batch { id String @id @default(uuid()) courseId String course Course @relation(fields: [courseId], references: [id]) name String teacherId String? teacher Employee? @relation("BatchTeacher", fields: [teacherId], references: [id]) startDate DateTime? endDate DateTime? capacity Int? scheduleNotes String? status String @default("PLANNED") schedules BatchSchedule[] enrollments Enrollment[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model BatchSchedule { id String @id @default(uuid()) batchId String batch Batch @relation(fields: [batchId], references: [id], onDelete: Cascade) dayOfWeek String? startTime String? endTime String? room String? }
model Enrollment { id String @id @default(uuid()) personId String person Person @relation(fields: [personId], references: [id]) batchId String batch Batch @relation(fields: [batchId], references: [id]) status String @default("ENROLLED") enrolledAt DateTime @default(now()) feeAmount Decimal? @db.Decimal(12, 2) notes String? attendance AttendanceRecord[] assessments AssessmentResult[] charges Charge[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt @@unique([personId, batchId]) }
model AttendanceRecord { id String @id @default(uuid()) enrollmentId String? enrollment Enrollment? @relation(fields: [enrollmentId], references: [id], onDelete: Cascade) employeeId String? employee Employee? @relation(fields: [employeeId], references: [id], onDelete: Cascade) date DateTime status AttendanceStatus remarks String? createdAt DateTime @default(now()) @@index([date]) }
model AssessmentResult { id String @id @default(uuid()) enrollmentId String enrollment Enrollment @relation(fields: [enrollmentId], references: [id], onDelete: Cascade) type String subject String? score Decimal? @db.Decimal(6, 2) maxScore Decimal? @db.Decimal(6, 2) remarks String? assessedAt DateTime @default(now()) }
model InfraCase { id String @id @default(uuid()) caseRecordId String @unique caseRecord CaseRecord @relation(fields: [caseRecordId], references: [id], onDelete: Cascade) serviceLine String? requirementSummary String? siteLocation String? status String? requirements InfraRequirement[] proposals Proposal[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model InfraRequirement { id String @id @default(uuid()) infraCaseId String infraCase InfraCase @relation(fields: [infraCaseId], references: [id], onDelete: Cascade) title String details String? priority String? }
model Proposal { id String @id @default(uuid()) infraCaseId String infraCase InfraCase @relation(fields: [infraCaseId], references: [id], onDelete: Cascade) title String amount Decimal? @db.Decimal(12, 2) currency String @default("INR") status String @default("DRAFT") validUntil DateTime? notes String? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Beneficiary { id String @id @default(uuid()) personId String @unique person Person @relation(fields: [personId], references: [id], onDelete: Cascade) category String? needsSummary String? status String @default("ACTIVE") supports BeneficiarySupport[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Program { id String @id @default(uuid()) name String description String? status String @default("ACTIVE") startDate DateTime? endDate DateTime? activities ProgramActivity[] donations Donation[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model ProgramActivity { id String @id @default(uuid()) programId String program Program @relation(fields: [programId], references: [id], onDelete: Cascade) name String date DateTime? location String? notes String? supports BeneficiarySupport[] assignments VolunteerAssignment[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model BeneficiarySupport { id String @id @default(uuid()) beneficiaryId String beneficiary Beneficiary @relation(fields: [beneficiaryId], references: [id], onDelete: Cascade) activityId String? activity ProgramActivity? @relation(fields: [activityId], references: [id]) supportType String? notes String? providedAt DateTime @default(now()) }
model Volunteer { id String @id @default(uuid()) personId String @unique person Person @relation(fields: [personId], references: [id], onDelete: Cascade) skills String? availability String? status String @default("ACTIVE") assignments VolunteerAssignment[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model VolunteerAssignment { id String @id @default(uuid()) volunteerId String volunteer Volunteer @relation(fields: [volunteerId], references: [id], onDelete: Cascade) activityId String activity ProgramActivity @relation(fields: [activityId], references: [id], onDelete: Cascade) role String? status String @default("ASSIGNED") }
model Donation { id String @id @default(uuid()) donorName String donorContact String? amount Decimal @db.Decimal(12, 2) currency String @default("INR") mode PaymentMode? status DonationStatus @default(RECEIVED) programId String? program Program? @relation(fields: [programId], references: [id]) receivedAt DateTime? notes String? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Employee { id String @id @default(uuid()) userId String? @unique user User? @relation(fields: [userId], references: [id]) employeeCode String? @unique firstName String lastName String? email String? phone String? department String? designation String? managerId String? manager Employee? @relation("Manager", fields: [managerId], references: [id]) reports Employee[] @relation("Manager") orgUnitId String? orgUnit OrganizationUnit? @relation(fields: [orgUnitId], references: [id]) joinDate DateTime? status String @default("ACTIVE") bankAccountEnc String? bankAccountMasked String? salaryAmount Decimal? @db.Decimal(12, 2) documents EmployeeDocument[] leaveRequests LeaveRequest[] leaveBalances LeaveBalance[] attendance AttendanceRecord[] payrollItems PayrollItem[] batches Batch[] @relation("BatchTeacher") performanceReviews PerformanceReview[] @relation("ReviewEmployee") devices EmployeeDevice[] callLogs CallLog[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt deletedAt DateTime? BreakRecord BreakRecord[] }
model LeaveRequest { id String @id @default(uuid()) employeeId String employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade) type String startDate DateTime endDate DateTime reason String? status LeaveStatus @default(PENDING) approverId String? decisionNote String? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model LeaveBalance { id String @id @default(uuid()) employeeId String employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade) leaveType String year Int balance Decimal @db.Decimal(6, 2) @@unique([employeeId, leaveType, year]) }
model EmployeeDocument { id String @id @default(uuid()) employeeId String employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade) type String title String fileName String? storageKey String? sensitivity DocumentSensitivity @default(SENSITIVE) createdAt DateTime @default(now()) }
model Policy { id String @id @default(uuid()) title String content String version String? isActive Boolean @default(true) acknowledgements PolicyAcknowledgement[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model PolicyAcknowledgement { id String @id @default(uuid()) policyId String policy Policy @relation(fields: [policyId], references: [id], onDelete: Cascade) employeeId String acknowledgedAt DateTime @default(now()) @@unique([policyId, employeeId]) }
model PayrollRun { id String @id @default(uuid()) periodStart DateTime periodEnd DateTime status String @default("DRAFT") notes String? items PayrollItem[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model PayrollItem { id String @id @default(uuid()) payrollRunId String payrollRun PayrollRun @relation(fields: [payrollRunId], references: [id], onDelete: Cascade) employeeId String employee Employee @relation(fields: [employeeId], references: [id]) grossAmount Decimal @db.Decimal(12, 2) deductions Decimal @default(0) @db.Decimal(12, 2) netAmount Decimal @db.Decimal(12, 2) status String @default("PENDING") payments PayrollPayment[] }
model PayrollPayment { id String @id @default(uuid()) payrollItemId String payrollItem PayrollItem @relation(fields: [payrollItemId], references: [id], onDelete: Cascade) amount Decimal @db.Decimal(12, 2) mode PaymentMode reference String? paidAt DateTime @default(now()) notes String? }
model PerformanceReview { id String @id @default(uuid()) employeeId String employee Employee @relation("ReviewEmployee", fields: [employeeId], references: [id], onDelete: Cascade) period String? rating Int? summary String? goals String? reviewedById String? createdAt DateTime @default(now()) }
model Charge { id String @id @default(uuid()) caseId String? case CaseRecord? @relation(fields: [caseId], references: [id]) enrollmentId String? enrollment Enrollment? @relation(fields: [enrollmentId], references: [id]) description String amount Decimal @db.Decimal(12, 2) currency String @default("INR") dueDate DateTime? status String @default("PENDING") allocations PaymentAllocation[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model Payment { id String @id @default(uuid()) personId String? amount Decimal @db.Decimal(12, 2) currency String @default("INR") mode PaymentMode status PaymentStatus @default(RECEIVED) reference String? receivedAt DateTime @default(now()) notes String? externalRef String? allocations PaymentAllocation[] createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model PaymentAllocation { id String @id @default(uuid()) paymentId String payment Payment @relation(fields: [paymentId], references: [id], onDelete: Cascade) chargeId String charge Charge @relation(fields: [chargeId], references: [id], onDelete: Cascade) amount Decimal @db.Decimal(12, 2) }
model EmployeeDevice { id String @id @default(uuid()) employeeId String employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade) label String? platform String @default("ANDROID") deviceIdentifier String? tokenHash String tokenPrefix String isActive Boolean @default(true) lastSeenAt DateTime? issuedById String? issuedBy User? @relation("DeviceIssuedBy", fields: [issuedById], references: [id]) revokedAt DateTime? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt callLogs CallLog[] @@index([employeeId, isActive]) @@index([tokenPrefix]) }
model BreakRecord { id String @id @default(uuid()) employeeId String employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade) type String @default("BREAK") startedAt DateTime @default(now()) endedAt DateTime? notes String? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt @@index([employeeId, startedAt]) }
model InternalMessage { id String @id @default(uuid()) senderId String sender User @relation("MessageSender", fields: [senderId], references: [id]) recipientId String recipient User @relation("MessageRecipient", fields: [recipientId], references: [id]) subject String? body String readAt DateTime? createdAt DateTime @default(now()) @@index([recipientId, createdAt]) @@index([senderId, createdAt]) }
model AutomationRuleSetting { id String @id @default(uuid()) ruleId String @unique enabled Boolean @default(true) requireApproval Boolean @default(false) config Json? lastRunAt DateTime? updatedById String? updatedBy User? @relation("AutomationRuleUpdatedBy", fields: [updatedById], references: [id]) createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
model CallLog { id String @id @default(uuid()) employeeId String employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade) deviceId String? device EmployeeDevice? @relation(fields: [deviceId], references: [id]) direction String @default("UNKNOWN") phoneNumber String contactName String? startedAt DateTime endedAt DateTime? durationSeconds Int @default(0) status String @default("LOGGED") externalId String? recordingStorageKey String? recordingFileName String? recordingMimeType String? recordingSizeBytes Int? notes String? metadata Json? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt @@unique([deviceId, externalId]) @@index([employeeId, startedAt]) @@index([phoneNumber]) @@index([startedAt]) }
model Document { id String @id @default(uuid()) title String fileName String mimeType String? sizeBytes Int? storageKey String sensitivity DocumentSensitivity @default(NORMAL) uploadedById String? links DocumentLink[] accessLogs DocumentAccessLog[] createdAt DateTime @default(now()) deletedAt DateTime? }
model DocumentLink { id String @id @default(uuid()) documentId String document Document @relation(fields: [documentId], references: [id], onDelete: Cascade) personId String? person Person? @relation(fields: [personId], references: [id]) caseId String? case CaseRecord? @relation(fields: [caseId], references: [id]) entityType String? entityId String? createdAt DateTime @default(now()) }
model DocumentAccessLog { id String @id @default(uuid()) documentId String document Document @relation(fields: [documentId], references: [id], onDelete: Cascade) userId String? action String createdAt DateTime @default(now()) }
model AuditLog { id String @id @default(uuid()) actorId String? actor User? @relation("AuditActor", fields: [actorId], references: [id]) action String entityType String entityId String? summary String? before Json? after Json? ip String? createdAt DateTime @default(now()) @@index([entityType, entityId]) @@index([createdAt]) }
model Notification { id String @id @default(uuid()) userId String? user User? @relation(fields: [userId], references: [id]) channel String title String body String? status String @default("PENDING") meta Json? sentAt DateTime? createdAt DateTime @default(now()) }
model OutboxEvent { id String @id @default(uuid()) type String payload Json status String @default("PENDING") attempts Int @default(0) lastError String? availableAt DateTime @default(now()) processedAt DateTime? createdAt DateTime @default(now()) @@index([status, availableAt]) }
model IntegrationSyncRecord { id String @id @default(uuid()) integration String direction String entityType String? entityId String? externalId String? status String message String? payload Json? createdAt DateTime @default(now()) @@index([integration, externalId]) }
model DocumentChecklistItem { id String @id @default(uuid()) caseId String case CaseRecord @relation(fields: [caseId], references: [id], onDelete: Cascade) title String status String @default("PENDING") notes String? required Boolean @default(true) receivedAt DateTime? verifiedAt DateTime? createdAt DateTime @default(now()) updatedAt DateTime @updatedAt }
```

> Note: The schema above is an audit-compact rendering of the actual `prisma/schema.prisma` (same models/fields/enums/relations/indexes; comments/defaults preserved where important). No secrets present.

## 6. Existing Functionality (Module Inventory)

Status key: **Implemented** = real DB/API/UI path observed; **Partial** = exists but incomplete/hardened/limited; **Planned/Stub** = config/docs/scaffold only; **Missing** = not found.

| Module | Status | Backend | Frontend | API | Tests | Remaining work |
|---|---|---|---|---|---|---|
| Authentication (credentials login/session) | Implemented | NextAuth credentials + bcrypt + Prisma user lookup + JWT | `/login` page | `/api/auth/[...nextauth]` | Indirect via integration tests using `getServerSession` mock; no dedicated auth E2E | Rate limiting/lockout, MFA/SSO, password reset/change flow, session hardening review |
| Dashboard | Partial | Aggregates via Prisma queries (page-level) | `/dashboard` | Uses multiple APIs/data (page) | No dashboard-specific test | Role-specific KPI depth (MD/CEO/CTO/telecaller), stronger scoping, performance/empty states |
| CRM leads | Implemented (core) | Prisma + Zod + RBAC + ownership + audit | `/leads`, `/leads/[id]` | `/api/leads`, `/api/leads/[id]`, `/api/leads/[id]/convert` | RBAC integration covers leads; security guard checks ownership on id routes | Finer field-level masking/permissions, dedupe UI polish, assignment rules, pagination/filters hardening |
| Lead assignment | Partial | ownerId set/updated; manager-only reassignment | In leads UI/API | lead create/patch | Covered indirectly by RBAC tests | Dept/team scoping, workload/round-robin rules, audit of reassignment policy |
| Sales pipeline (generic) | Implemented (core) | Pipeline/stage models + case stage transition transaction | `/pipelines`, case flows | `/api/pipelines`, `/api/cases/*/stage` | Some API tests touch pipelines/cases | Config UI for stage admin, SLA automation, per-vertical validation rules |
| Tasks & follow-ups | Partial | Task CRUD/list with ownership scope | surfaced in workspaces/pages | `/api/tasks`, `/api/tasks/[id]` | Ownership checks present; limited tests | Reminders/notifications UX, escalation, task views by role/team, completeness of all screens |
| Customer interactions | Partial | Interaction create/list with ownership checks | case/lead flows | `/api/interactions` | Limited direct tests | Rich timeline UX, channel-specific metadata validation, dedupe/linking rules |
| Case management | Partial/Implemented core | Case create/detail/stage/checklists/milestones | `/cases/[id]`, vertical pages | `/api/cases/*` + vertical case routes | RBAC integration touches case routes | Uniform workflow per vertical, stronger status/transition rules, full UI completeness |
| Immigration workflows | Partial | Immigration case/assessment/applications/checklist/milestones APIs | `/immigration` | `/api/immigration/*` | Security guard checks some mutation routes | End-to-end document/checklist/app decision workflow, validations, role-specific screens |
| HRMS (admin) | Partial | Employees/leaves/attendance/payroll/policies/docs endpoints | `/hrms` | `/api/hrms/*` | RBAC integration includes HRMS areas | Full HR lifecycle, approvals/policies, audit/scoping hardening |
| Leave management | Partial | Leave request/balance/approve-ish routes exist | HRMS/My Workspace | `/api/hrms/leaves*` | Some integration coverage | Policy rules (carry-forward expiry unconfirmed), notifications, manager/dept scope completeness |
| Employee self-service | Partial | Self-service endpoint scoped to linked employee for non-managers | `/my-workspace` | `/api/hrms/self-service`, `/api/hrms/breaks`, docs/payslips | Partial | Full profile/docs/requests UX, mobile-friendly, stronger identity linkage checks |
| Finance | Partial | Charges/payments/allocations/refund request/status/reconciliation | `/finance` | `/api/finance/*` | RBAC integration includes finance | Full approval workflow per "MD or CEO approval" policy, invoice/receipt lifecycle, stricter scope/audit |
| Refunds | Partial | Refund request creates PENDING `REFUND_REQ:*`; status PATCH flow exists | Finance UI/API | `/api/finance/payments/[id]/refund`, `/api/finance/payments/[id]` | Partial | Explicit MD/CEO approval enforcement, maker-checker separation, reason/ledger/reporting |
| Reconciliation | Partial | Reconciliation summary endpoint/UI | Finance/reports | `/api/finance/reconciliation` | Limited | Bank statement/import matching, discrepancy workflow, export controls |
| Reports & exports | Partial | DB-backed report aggregates + finance exports | `/reports` | `/api/reports`, `/api/finance/exports/*` | No report correctness tests | Role-scoped reports, CSV/PDF coverage, scheduled delivery, data definitions |
| Notifications | Partial | In-app Notification records created by automations | No dedicated inbox UI audited | DB model + automation writes | No direct tests | Delivery channels, read UI, preferences, retry/outbox processing |
| Document management | Partial | Upload/download/list, private storage/Drive adapter, access log for download | `/documents` | `/api/documents/*` | Security test checks download route guards | List scoping, delete/versioning, malware scanning, signed URLs, consistent sensitive masking |
| Backup & restore | Partial (runbook + prior drill reported) | Runbook docs/scripts guidance; no in-repo automated backup job | N/A | N/A | Prior isolated restore drill reported in docs/context (not rerun now) | Automated host backups, scheduled restore drills, offsite retention |
| RBAC | Partial | Role/permission helpers and per-route guards | Role-aware UI partially | most `/api/*` | `rbac.test.ts`, `security.test.ts`, `api-rbac.integration.test.ts` | Exhaustive per-route/per-action matrix, dept/org scope, admin/user management hardening |
| Audit logging | Partial | `auditLog()` helper + many mutation routes + document access logs | not a full admin UI | N/A | Some assertions in security/integration tests | Immutable guarantees/retention, coverage for all reads/exports/sensitive actions, audit UI |
| Calls/call tracking | Implemented (CRM-side) | Device token ingest, logs/stats/devices, optional recording upload/download | `/calls` | `/api/calls/*` | `calls.integration.test.ts` | Real device/APK field test, consent/policy, recording policy, anti-abuse/rate limits |
| Messaging (internal) | Partial | Sender/recipient messaging + mark read | `/messages` | `/api/messages`, `/api/messages/[id]` | No direct tests | Threads/notifications, attachments, retention, abuse/reporting controls |
| Breaks | Partial | Start/end/list break records tied to employee | `/my-workspace` | `/api/hrms/breaks*` | No direct tests | Policy/reporting, manager visibility rules, edit/audit constraints |
| Meta lead intake | Partial (adapter) | Signed webhook verification + dedupe + lead/person create | No admin UI | `/api/integrations/meta/leads` | Security guard allows signed route | Live Meta app/webhook config, field mapping, error/outbox/retry observability |
| Google Drive storage | Partial (config-gated) | Drive adapter for upload/download with local fallback | document/call recording flows use storage | N/A | Real smoke test done earlier in session (reported) / not rerun now | Prod env config, folder perms, migration of existing local files, failure handling |
| WhatsApp official platform | Stub/Planned | Env placeholders only | none audited | none | none | Official API adapter, templates/webhook verification, opt-in/compliance |
| Dora CRM migration | Stub/Planned (explicitly no migration now) | env placeholder / docs mention | none | none | none | Only if approved; mapping/import/audit/reconciliation |
| Users/admin management | Partial/Risky | basic list endpoint | settings/users not fully audited | `/api/users` | No admin-only test | Admin-only guard, CRUD, role assignment audit, password reset, scope |
| E2E critical flows | Scaffold only | Playwright config/spec exists | N/A | N/A | Not executed | Install Playwright deps/browsers, runnable environment, stable selectors/test data |

## 7. Security Audit (Verified / Observed)

### Strengths observed
- Passwords hashed with bcrypt (`auth.ts`, seed uses bcrypt hash).
- NextAuth credentials + JWT sessions; active-user check on login.
- RBAC helpers exist; many routes call `requirePermission`/`requireUser`.
- Owner/record access checks exist on key CRM/case/task/document/call flows (`assertRecordAccess`, `ownedWhere`).
- Zod validation present on many mutating routes (leads/tasks/calls/messages/breaks/refunds/payments etc.).
- Audit logging helper used in many mutations; document download logs access.
- Document upload validates size (10MB) and MIME allowlist; call recording upload max 25MB.
- Sensitive-data crypto utility exists (AES-256-GCM); person schema includes encrypted/masked sensitive fields.
- Meta webhook route uses signature verification path (and security test enforces this exception).
- Diagnostics endpoint reports env presence/status, not secret values.

### Findings / gaps (not destructive-tested)
| Severity | Finding | Evidence | Notes |
|---|---|---|---|
| High | No global middleware/centralized auth enforcement | no `src/middleware.ts`; security test scans for per-route guards | Reliance on every route remembering guard; regression risk. |
| High | RBAC/ownership coverage inconsistent across modules | SECURITY.md matrix + route inspection (`/api/users` uses `crm.*` read-only guard, docs list has no scope, reports broad aggregates, HRMS/finance many role-gated only) | IDOR/data-leak risk in less-hardened modules. |
| High | No rate limiting / brute-force / abuse protection | no rate-limit middleware/lib found; login route uses NextAuth default config | Login, webhooks, ingest endpoints need throttling. |
| High | Production security controls missing | README/SECURITY note no SSO/MFA, local storage in dev, secrets/backup discipline pending | Not go-live ready. |
| Medium | CSRF posture unclear beyond NextAuth defaults | no explicit CSRF token mechanism for custom APIs; cookie-authenticated app routes | Needs review for browser-initiated state-changing requests. |
| Medium | Sensitive-field encryption/masking not consistently enforced at API boundaries | crypto helpers exist; not all read paths audited for masking | Risk of overexposure depending on route/query. |
| Medium | File upload security incomplete | MIME/size checks exist; no AV/malware scan, no content sniffing, local disk storage | Private files also stored in `.data/uploads`. |
| Medium | Users endpoint too permissive for directory/admin use | `/api/users` requires `crm.*` and returns active users; SECURITY.md flags admin-only hardening needed | Potential internal data exposure. |
| Medium | Outbox/notification delivery lacks worker/security review | OutboxEvent exists but no processor; notifications stored as PENDING | Could become stale/leaky if expanded. |
| Low/Medium | Dependency and supply-chain posture not fully audited | `npm audit` not run (not requested; can be noisy/networked); nodemailer added locally | Run audited fix review before prod. |
| Low | Audit log write failures are swallowed | `auditLog()` catches and console.errors | Availability over completeness; may lose audit events. |
| Info | Prisma used (parameterized ORM) reduces SQL injection risk | Prisma queries throughout | Raw query only `SELECT 1` in diagnostics. |
| Info | XSS/CSRF not penetration-tested | no runtime DAST/pentest performed | Only static inspection. |

**Security test guardrails present:** `src/lib/security.test.ts` checks (1) every API route has auth/permission guard except NextAuth and signed Meta webhook, (2) document download has RBAC + access log + sensitive handling, (3) selected high-risk mutation routes include `assertRecordAccess`.

## 8. Testing & Quality

### Existing tests (verified)
- `src/lib/crypto.test.ts` (2 tests)
- `src/lib/security.test.ts` (3 tests)
- `src/lib/rbac.test.ts` (10 tests)
- `src/lib/calls.integration.test.ts` (6 tests, real DB)
- `src/lib/api-rbac.integration.test.ts` (66 tests, real DB)
- `e2e/critical.spec.ts` (Playwright scaffold, not executed)

### Executed in this audit (safe)
- `npx tsc --noEmit` — **PASS** (exit 0).
- `npm test` (`vitest run`) — **PASS**: 5 files, 87 tests passed, 0 failed. Duration ~5.35s. DB-backed integration tests ran and passed (they clean up test-created records per prior project practice; no schema changes).

### Not executed / blocked
- `npx prisma migrate status` — **NOT COMPLETED** (DB unreachable at `localhost:5432` in this audit run; P1001).
- `npm run build` — not rerun in this audit (earlier reported pass in context; build is heavier). 
- `npm run lint` — not run (Next lint may prompt/configure; avoided).
- Playwright E2E — not run (`@playwright/test` dependency/browsers not confirmed installed; scaffold only).
- `npm audit` — not run (network/report noise; not requested as safe mutation-free requirement).

### Coverage assessment
- Good: RBAC helper unit coverage, static security guardrails, substantial DB-backed RBAC/integration coverage for selected routes (66 cases), call ingest integration.
- Missing: E2E execution, auth flow tests, negative tests for every route, finance/HRMS/documents/report correctness tests, webhook signature negative/positive integration tests, performance/load tests, migration/deploy smoke in CI.

## 9. Infrastructure & Deployment

- **Docker:** `docker-compose.yml` provisions Postgres 16-alpine with persistent volume `dreamz_pg_data`.
- **DB:** PostgreSQL (`dreamz_os`, local dev port 5432). Prisma migrations exist (5). `.env` exists locally (gitignored); values not inspected.
- **Environment variable names (from `.env.example` / code):** `DATABASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `STORAGE_DRIVER`, `LOCAL_STORAGE_PATH`, `DORA_CRM_MODE`, `GOOGLE_SHEETS_MODE`, `GOOGLE_DRIVE_MODE`, `GOOGLE_DRIVE_FOLDER_ID`, `WHATSAPP_MODE`, `EMAIL_MODE`, `META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN`; code also references `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM`, `AUTOMATION_CRON_SECRET`, `SENSITIVE_DATA_KEY` (diagnostics naming) — **naming inconsistency risk** (`DATA_ENCRYPTION_KEY` vs `SENSITIVE_DATA_KEY`).
- **Deployment:** No Dockerfile/CI workflow/Vercel config observed. Runbook documents manual VPS deploy (Node 20+, Postgres, PM2/Nginx/Caddy/Let's Encrypt, `prisma migrate deploy`, `npm run build/start`).
- **Hosting:** target `os.dreamzpower.com`; not deployed (no VPS/DNS access confirmed in context).
- **CI/CD:** none found in repo (`.github/workflows` not present).
- **Logging/monitoring:** console logs; AuditLog/IntegrationSyncRecord/Notification/OutboxEvent tables; diagnostics endpoint. No external APM/log pipeline.
- **Backups:** runbook includes pg_dump/restore drill instructions; no automated backup script/scheduler in repo.
- **Storage:** local private `.data/uploads`; optional Google Drive adapter.

## 10. AI Integration Readiness (Dreamz OS)

### Readiness summary
- **Data readiness:** Good for CRM/ops AI (leads, interactions, tasks, cases, stage history, calls, messages, attendance, finance status). Data is relational and timestamped.
- **Access control readiness:** Moderate. RBAC exists but inconsistent; AI layer must use service-to-service auth and enforce Dreamz OS permissions/scopes, never direct unrestricted DB reads for user-facing features.
- **API readiness:** Moderate. Many CRUD endpoints exist but not designed as stable AI-tool APIs; no OpenAPI/spec/versioned internal API.
- **Auditability:** Good base (`AuditLog`, IntegrationSyncRecord, notifications) but needs AI-action audit events/model/version tracking.
- **Safety/compliance:** Sensitive PII exists (passport/ID/bank/contact). Masking/encryption partial. AI must minimize data exposure and log prompts/outputs policy-safely.

### Opportunities

#### A. AI CRM Intelligence
| Feature | Required data | Existing models | Required APIs | Proposed architecture | Model training needed? | Conventional algorithms sufficient? |
|---|---|---|---|---|---|---|
| Lead scoring | lead status/age/source/campaign/vertical/owner, interactions count/recency, tasks, conversion outcome | Lead, LeadSource, Campaign, Interaction, Task, CaseRecord | `/ai/leads/score`, internal read API for lead features | Feature extractor service -> scoring model -> write score/explanation to Lead.score or AIInsight table | Optional (start heuristic/logistic regression) | Yes initially (rules + logistic regression/GBDT) |
| Conversion prediction | historical leads with outcomes, timelines, stage/interaction features | Lead, Interaction, Task, CaseRecord, CaseStageHistory | `/ai/leads/conversion-prediction` | Batch training + daily inference job; store probability + top factors | Recommended for accuracy later | Baseline yes (logistic regression), ML better over time |
| Lead classification | interestedService, notes, source, interaction text, vertical | Lead, LeadSource, Interaction | `/ai/leads/classify` | Text + metadata classifier; rules fallback | Optional | Rules/keywords often enough for v1; small classifier later |
| Customer segmentation | demographics, vertical, value, engagement, outcomes | Person, Lead, CaseRecord, Payment/Charge, Interaction | `/ai/segments` | Batch clustering/RFM-style segmentation | No for basic segmentation | Yes (RFM/rules/k-means) |
| Follow-up recommendations | nextFollowUpAt, last interaction, lead status/owner, outcomes | Lead, Interaction, Task, User | `/ai/leads/{id}/next-action` | Rules engine + optional LLM summarizer | No | Yes (rules/SLA engine) |
| Sales forecasting | pipeline counts, stage conversion rates, deal values/charges, seasonality | Lead, CaseRecord, PipelineStage, Charge/Payment | `/ai/forecast/sales` | Aggregate metrics + time-series model | Optional | Yes for baseline (moving average/funnel math); model later |

#### B. AI Business Assistant
| Feature | Required data | Existing models | Required APIs | Proposed architecture | Model training needed? | Conventional algorithms sufficient? |
|---|---|---|---|---|---|---|
| Natural-language business queries | RBAC-scoped CRM/HRMS/finance aggregates | most models | `/ai/assistant/query` + scoped data APIs | LLM tool-calling over vetted read-only APIs; no raw SQL from user | Usually no (use hosted/local LLM) | N/A (LLM + deterministic SQL/API tools) |
| CRM data analysis | leads/cases/interactions/tasks | Lead/Case/Interaction/Task | `/ai/analysis/crm` | NL->structured query planner -> API/SQL templates | No | Hybrid |
| Employee productivity insights | tasks, calls, attendance, breaks, interactions | Employee, Task, CallLog, AttendanceRecord, BreakRecord, Interaction | `/ai/insights/productivity` | Deterministic metrics + LLM narrative summary | No | Yes for metrics; LLM for summary |
| Management reporting | KPIs across modules | reports sources | `/ai/reports/summary` | Scheduled aggregation + templated LLM summary with citations | No | Yes for metrics; LLM optional |
| Automated summaries | case/lead timelines, notes, interactions | Lead, CaseRecord, Interaction, Task, Document metadata | `/ai/summaries/case/{id}` | RAG over scoped records; extractive summary first | No | Extractive/rules can work; LLM improves quality |

#### C. AI Document Intelligence
| Feature | Required data | Existing models | Required APIs | Proposed architecture | Model training needed? | Conventional algorithms sufficient? |
|---|---|---|---|---|---|---|
| Document classification | file metadata/content/text | Document, DocumentLink | `/ai/documents/classify` | OCR/text extract -> classifier | Maybe small model; pretrained often enough | Rules/keyword baseline possible |
| OCR | uploaded images/PDF scans | Document storage | `/ai/documents/ocr` | OCR worker (Tesseract/PaddleOCR) + text store | No (pretrained OCR) | Yes (OCR engine) |
| Information extraction | OCR/text + doc type | Document, Person, Immigration/Education/MBBS cases | `/ai/documents/extract` | Template/rule extraction + LLM/NER for semistructured docs | Sometimes | Templates/rules for fixed forms; ML for varied docs |
| Missing document detection | checklist vs linked docs | DocumentChecklistItem, DocumentLink, CaseRecord | `/ai/cases/{id}/missing-docs` | Deterministic checklist comparison + filename/type hints | No | Yes |
| Case document analysis | case docs + timeline | CaseRecord, Document, checklist, interactions | `/ai/cases/{id}/document-review` | RAG over case-scoped docs with permission checks | No | Partial; LLM helpful |

#### D. AI Communication Intelligence
| Feature | Required data | Existing models | Required APIs | Proposed architecture | Model training needed? | Conventional algorithms sufficient? |
|---|---|---|---|---|---|---|
| Customer enquiry classification | lead notes, interactions, messages, web/Meta lead fields | Lead, Interaction, InternalMessage, Campaign/LeadSource | `/ai/communications/classify` | Rule/keyword + small classifier/LLM | Optional | Rules baseline yes |
| Email/message categorization | message subject/body, metadata | InternalMessage, Notification, future email records | `/ai/communications/categorize` | Classification service with labels | Optional | Rules baseline yes |
| Response recommendations | enquiry + case/lead context | Lead, CaseRecord, Interaction, templates | `/ai/communications/suggest-reply` | Retrieval of templates/context + LLM draft | No | Templates/rules possible; LLM better |
| Language detection | text content | Interaction/Message/Document text | `/ai/communications/detect-language` | Lightweight language-id library/model | No | Yes (library) |

#### E. AI Workflow Automation
| Feature | Required data | Existing models | Required APIs | Proposed architecture | Model training needed? | Conventional algorithms sufficient? |
|---|---|---|---|---|---|---|
| Follow-up reminders | nextFollowUpAt, last interaction, lead owner | Lead, Interaction, Notification | existing automations + `/ai/workflows/followups` | Rules engine (already partly present) | No | Yes |
| Task recommendations | case stage, overdue items, SOPs | Task, CaseRecord, PipelineStage | `/ai/tasks/recommend` | Rules/templates per stage | No | Yes |
| Escalation detection | SLA breaches, inactivity, refund/leave pending | Lead/Task/Case/Payment/LeaveRequest | `/ai/workflows/escalations` | Deterministic thresholds + anomaly flags | Optional | Yes |
| Workflow prioritization | due dates, value, risk, owner capacity | Task, Lead, CaseRecord, Charge, CallLog | `/ai/workflows/prioritize` | Scoring formula + optional learned ranking | Optional | Yes initially |

## 11. Kaggle TPU v5e-8 Compatibility Assessment

> Assessment is based on known platform characteristics; no Kaggle TPU runtime was executed in this audit.

- **Kaggle TPU v5e-8:** suitable for JAX/Flax and TensorFlow/Keras workloads; also usable for PyTorch via **PyTorch/XLA** (with caveats). Best fit for transformer training/fine-tuning and embedding models that have XLA-compatible kernels.
- **JAX:** strong fit.
- **PyTorch/XLA:** possible, but requires XLA-friendly code/data loaders and avoids unsupported dynamic ops; more engineering friction than GPU-native PyTorch.
- **Hugging Face Transformers:** good for TensorFlow/Flax and some PyTorch/XLA flows; not every model/config is TPU-optimized. For inference-only small models, CPU/GPU may be simpler.
- **Training/fine-tuning:** feasible for small/medium text models (classification, embeddings, rerankers, small seq2seq) on curated internal datasets. Full LLM fine-tuning is constrained by Kaggle session/time/storage limits.
- **Dataset prep:** export from Postgres to redacted JSONL/CSV/Parquet; strict PII minimization/masking; deterministic train/val/test split; store dataset manifest/version.
- **Distributed training:** TPU v5e-8 gives 8 TPU cores; use data parallelism (JAX pmap/Flax, TF distribution strategy, or PyTorch/XLA SPMD). Keep batch sizes/static shapes TPU-friendly.
- **Model checkpointing/export:** save checkpoints to Kaggle output, then export ONNX/SavedModel/safetensors as applicable; version artifacts externally (object storage/Git LFS/model registry) before Kaggle session expiry.
- **Dreamz OS integration:** do **not** run TPU inside Dreamz OS. Use Kaggle for offline training/evaluation only; deploy exported models to a separate inference service (CPU/GPU) called by Dreamz OS via authenticated APIs.
- **Model recommendations (practical):**
  - Lead scoring/conversion: start with scikit-learn/logistic regression/gradient boosting on tabular features (CPU). No TPU needed.
  - Text classification (enquiry/intent): DistilBERT/mBERT-small or similar via Transformers; TPU fine-tuning possible if dataset is prepared.
  - Embeddings/RAG retrieval: small sentence-transformer class model; fine-tune on Kaggle TPU if needed, otherwise use pretrained.
  - OCR: Tesseract/PaddleOCR; GPU/CPU inference more practical than TPU training.
  - Assistant/summaries: prefer existing LLM API or small self-hosted instruction model for inference; Kaggle TPU only for limited fine-tuning experiments.

## 12. Proposed AI Architecture (Separate Layer, Permission-Safe)

```text
Dreamz OS (Next.js/Prisma/Postgres)
  ├─ Auth/RBAC/Audit (source of truth)
  ├─ AI Gateway API routes (server-side only)
  │    ├─ validates user session + permission + record scope
  │    ├─ builds minimal redacted context
  │    └─ calls AI service with service token + scoped payload
  └─ AI Insight tables / audit events

Separate AI Service (private network)
  ├─ Inference API (FastAPI)
  ├─ Model registry + version metadata
  ├─ Feature extraction / prompt templates
  ├─ Batch jobs (scoring, forecasts, summaries)
  ├─ OCR/doc pipeline worker
  ├─ Monitoring/logging
  └─ No direct DB credentials for Dreamz OS primary DB (preferred)

Offline Training (Kaggle TPU v5e-8)
  ├─ Redacted dataset export
  ├─ Train/evaluate notebooks/pipelines
  ├─ Checkpoints + metrics
  └─ Export versioned artifact -> model registry/storage
```

**Controls:** service-to-service auth (mTLS or signed JWT/service token), request-scoped RBAC assertions in Dreamz OS before data leaves app, PII redaction/minimization, audit log for every AI request/response metadata/model version, no AI-initiated privileged mutation without explicit user action/approval, rate limits and timeouts.

## 13. Prioritized Implementation Roadmap

1. **Stabilize/security hardening (prereq):** fix RBAC/ownership gaps (users/docs/reports/HRMS/finance), add rate limiting, unify env naming, admin-only diagnostics/users, audit coverage, backup automation.
2. **AI foundation (no model):** create AIInsight/AIJob tables, service auth, redacted read APIs, AI audit events, feature export scripts.
3. **Feature 1 (recommended): Follow-up/priority assistant + lead scoring baseline** using deterministic rules + simple tabular model.
4. **Feature 2:** Case/lead summarization over scoped timelines (LLM with strict context).
5. **Feature 3:** Missing-document detection + document OCR/classification pipeline.
6. **Feature 4:** Conversion prediction/forecasting with evaluated models.
7. **Feature 5:** NL business assistant with tool-calling over permissioned APIs.

## 14. Risks, Dependencies, Blockers

- **Security risk:** inconsistent route-level RBAC/scoping can leak data if AI or users access broad endpoints.
- **Data quality risk:** synthetic/dev data and incomplete real workflows limit model quality.
- **Policy risk:** MD/CEO finance approval rule not fully encoded; leave carry-forward expiry unclear.
- **Integration blockers:** live Google/Meta/WhatsApp/SMTP/domain/hosting credentials and DNS/VPS access.
- **Operational blockers:** no CI/CD, no production backup automation/restore drill on host, E2E not runnable.
- **Platform risk:** Kaggle TPU sessions are ephemeral/quotas apply; not suitable for production inference.
- **Privacy risk:** PII/sensitive docs/call logs require strict minimization, retention, and consent.

## 15. Checks Executed in This Audit

| Check | Result | Notes |
|---|---|---|
| Repo inspection (tree/files/routes/schema/docs) | Completed | Read-only inspection. |
| `npx tsc --noEmit` | PASS | Exit 0. |
| `npm test` | PASS | 5 files, 87 tests passed, 0 failed. |
| `npx prisma migrate status` | NOT COMPLETED | DB not reachable at `localhost:5432` (P1001) during audit. |
| `npm run build` | NOT RUN now | Previously reported passing in recent context; not rerun. |
| `npm run lint` | NOT RUN | Avoided interactive/config risk. |
| Playwright E2E | NOT RUN | Scaffold only; deps/browsers not verified. |
| DB mutation/schema changes | NONE | No migrations applied/reset; no schema edits. |

## 16. Recommended First AI Feature

**Follow-up prioritization + lead scoring (rules-first, ML-ready).** It uses existing Lead/Interaction/Task/Case data, gives immediate sales value, can be implemented safely with deterministic logic and permission-scoped APIs, creates labeled outcome data, and avoids sensitive-document/LLM compliance complexity of document or free-form assistant features. Add model-based scoring only after data quality and RBAC hardening. 
