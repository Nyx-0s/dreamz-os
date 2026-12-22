# Dreamz OS

Internal operating system and CRM for Dreamz Power, Rohtak.

## Stack
- Next.js 14 (App Router) + TypeScript
- PostgreSQL 16 + Prisma ORM
- NextAuth (credentials) + server-side RBAC
- Vitest for automated tests

## Quick start (development)

### Prerequisites
- Node.js 20+
- Docker Desktop

### Setup
`ash
cp .env.example .env
docker compose up -d
npm install
npx prisma migrate dev --name init
npx prisma db seed
npm run dev
`

Open http://localhost:3000

### Default synthetic users (dev seed only)
Employee logins are the person's own name: `firstname.lastname@dreams.local`.
- system.admin@dreams.local / Password@123 (Super Admin — the owner)
- rakesh.sharma@dreams.local / Password@123 (MD)
- anita.verma@dreams.local / Password@123 (CEO)
- neha.gupta@dreams.local / Password@123 (HR Manager)
- sanjay.bansal@dreams.local / Password@123 (Finance Manager)
- priya.sharma@dreams.local / Password@123 (Employee / Counsellor)

Full list of 17 local accounts: see "Local development accounts" below.

> **Owner account:** in the running workspace database the Super Admin signs in as `aryan.ahlawat@dreamz.local`.
> Its password is set privately by the owner and is deliberately not written here. A freshly seeded local
> database (the synthetic list above) creates `system.admin@dreams.local` instead.

## Scripts
- 
pm run dev - start dev server
- 
pm run build - production build
- 
pm run test - run tests
- 
pm run lint - lint
- 
pm run prisma:migrate - run migrations
- 
pm run prisma:seed - seed synthetic data

## Documentation
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md)
- [DEVELOPMENT-STATUS.md](DEVELOPMENT-STATUS.md)
- [SECURITY.md](SECURITY.md)

## Important
- Uses synthetic development data only. Do not import real company data without authorization.
- Dora CRM migration adapter is a stub until exports/credentials are provided.
- Dreamz Infra Solutions module is configurable; service catalog/workflow must be verified with business.

## Local database in one command (no Docker required)
`bash scripts/ensure-db.sh` (or `npm run db:ensure:local`) makes the local development database ready, idempotently:
- creates `.env` with generated secrets if it is missing (never overwrites an existing `.env`);
- when `DATABASE_URL` uses the local defaults (`dreamz` / `dreamz_dev_password` @ `127.0.0.1:5432/dreamz_os`), installs PostgreSQL via apt if it is missing (root/sudo), starts it, and creates the role + database;
- applies pending Prisma migrations (`prisma migrate deploy`);
- only when the database has **no users yet**: runs the demo seed, `roles:sync`, and `users:dev-accounts`. An existing database is never re-seeded and passwords are never reset.

### Local development accounts (created by `npm run users:dev-accounts`, local databases only)
All use the password `Password@123`. The script refuses to run when `NODE_ENV=production` or the database host is not localhost.

| Name | Email | Role | Department |
| --- | --- | --- | --- |
| System Admin (owner) | system.admin@dreams.local | Super Admin | Management |
| Rakesh Sharma | rakesh.sharma@dreams.local | MD | Management |
| Anita Verma | anita.verma@dreams.local | CEO | Management |
| Neha Gupta | neha.gupta@dreams.local | HR Manager | HR & Administration |
| Vikram Singh | vikram.singh@dreams.local | Operations Manager | Immigration |
| Pooja Malik | pooja.malik@dreams.local | Team Leader | Sales & Counselling |
| Sanjay Bansal | sanjay.bansal@dreams.local | Finance Manager | Finance |
| Priya Sharma | priya.sharma@dreams.local | Employee | Sales & Counselling |
| Ravi Kumar | ravi.kumar@dreams.local | Employee | Sales & Counselling |
| Deepak Yadav | deepak.yadav@dreams.local | Employee | Immigration |
| Anjali Mehta | anjali.mehta@dreams.local | Employee | Language Academy |
| Neha Kapoor | neha.kapoor@dreams.local | Employee | MBBS Abroad |
| Karan Choudhary | karan.choudhary@dreams.local | Employee | Education |
| Simran Kaur | simran.kaur@dreams.local | Employee | Marketing |
| Arjun Nair | arjun.nair@dreams.local | Employee | IT & Automation |
| Kavita Rani | kavita.rani@dreams.local | Employee | Foundation |
| Rakesh Dalal | rakesh.dalal@dreams.local | Employee | Infra Solutions |

The people are synthetic demo identities. `users:dev-accounts` derives every email from the person's name
(`src/lib/employee-email.ts`) and **renames an old role-style account in place** (same user id, roles, records and
employee links) — no `hr@`, `finance@` or `admin@` mailboxes exist.

### Employee email policy: `firstname.lastname@dreams.local`
- New users (Settings → Users & access, or `npm run users:onboard -- --name "Priya Sharma" ...`) get their name-based
  address automatically; if two people share a name the second gets `first.last2@dreams.local`.
- Existing role-style addresses (admin@, md@, hr@, finance@ … or anything on the legacy `@dreamz.local` demo domain)
  are converted in place with `npm run users:name-emails` (preview first with `-- --dry-run`; `-- --all` also converts
  custom addresses). Passwords, roles, per-user permissions, owned records, audit history and manager links are kept.
  Employee records without a login get the same treatment for their contact email.

### Dashboards and per-user permissions
- **Super Admin (the owner)** — "Super Admin command centre": every view and every record, including everything MD and
  CEO see, plus user/permission control, audit counts and a "Latest recorded changes" list. Only a Super Admin can grant
  `admin.*` or `*` to anyone, assign the Super Admin role, or edit/reset another Super Admin account.
- **MD and CEO** — "Leadership overview": org-wide sales, delivery, people and money, plus the **Assign a task to anyone**
  panel (any active person, optionally linked to any lead or case). MD/CEO can manage users too, but never a Super Admin.
- Other roles keep their own desks (People & HR, Finance, Operations, Team, My day).
- **Per-user permissions** (`UserPermission` table + `src/lib/rbac.ts`): in Settings → Users & access → Edit, an admin can
  grant extra permissions to one person on top of their role bundle (role-inherited permissions are shown as "via role").
  Effective permissions = role permissions ∪ direct grants, re-read on every session check so a grant or revoke applies on
  the person's next page load. Unknown keys are rejected; every change is audited (`UPDATE_USER_ACCESS`).
On a real server, create people with `npm run users:onboard -- --name "Priya Sharma" --role Employee --department "Sales & Counselling"` (the email is derived from the name; temporary password + forced change).
