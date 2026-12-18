# Dreamz OS Deployment & Backup Runbook

## Target
- Domain: `dreamzpower.xyz` (Dreamz Power, Rohtak). `os.dreamzpower.xyz` may be used instead if DNS is set up on the `os` subdomain — use whichever host is canonical consistently in `NEXTAUTH_URL`, `APP_URL` and the proxy config.
- App: Next.js 14 + Prisma + PostgreSQL 16
- Repo: https://github.com/Nyx-0s/dreamz-os

## What must NOT be committed
- `.env` / `.env.local` (secrets)
- `.data/` (private uploads/call recordings)
- `backups/` (DB dumps)
- `node_modules/`, `.next/`

## Server prerequisites
- Node.js 20+
- PostgreSQL 16+ (or Docker)
- Persistent disk for `.data/uploads`
- Nginx/Caddy reverse proxy + SSL (Let's Encrypt)
- PM2 (or Docker compose service) for process management

## First deploy
1. Point DNS: `A` record `@` (dreamzpower.xyz) and `www` -> server IP (or `os` if using the subdomain).
2. Clone repo: `git clone https://github.com/Nyx-0s/dreamz-os.git`
3. Create `.env` from `.env.example` and set real values:
   - `DATABASE_URL`
   - `NEXTAUTH_URL=https://dreamzpower.xyz` and `APP_URL=https://dreamzpower.xyz`
   - `NEXTAUTH_SECRET` (strong random)
   - `DATA_ENCRYPTION_KEY` (32-byte key; `SENSITIVE_DATA_KEY` mirrors it for the diagnostics check)
   - `LOCAL_STORAGE_PATH=.data/uploads` (on persistent disk)
   - optional: `AUTOMATION_CRON_SECRET`, Google/WhatsApp/Meta/SMTP creds
4. Take a fresh DB backup (see Backups) before touching the schema.
5. Install, check, migrate, build:
   - `npm ci`
   - `npx prisma generate`
   - `npm run db:precheck-external-ref`  (**must exit 0** — the unique index on `Lead.externalRef` fails if duplicate non-null refs exist)
   - `npx prisma migrate deploy`  (**additive only; never reset**) — applies `20261216090000_lead_external_ref_unique` and `20261217120000_user_password_policy` (adds `User.mustChangePassword`, `User.passwordChangedAt`; existing users are unaffected)
   - `npm run roles:sync`  (idempotent; adds the approved roles/permissions from `src/lib/org.ts`, never removes legacy roles/grants)
   - `npm run build`
6. Start app:
   - PM2: `pm2 start npm --name dreamz-os -- start -- -p 3000`
   - or Dockerized Node process (preferred for reproducibility)
7. Nginx reverse proxy to `127.0.0.1:3000`; enable HTTPS.
8. Owner account + employee onboarding (never run the demo seed in production):
   - First owner/admin: `npm run users:onboard -- --email owner@dreamzpower.xyz --name "Owner Name" --role "Super Admin" --department Management`
   - Further employees: `npm run users:onboard -- --email <email> --name "<Full Name>" --role Employee --department "Sales & Counselling" --designation "Counsellor"`
   - Or use Settings → Users & Roles as an admin (creates the user + employee row and shows a one-time temporary password).
   - Temporary passwords are shown once, stored only as bcrypt hashes, and the user must set their own password at first sign-in (`/change-password`) before any other page or API is usable.
9. Verify:
   - `/login` loads (no pre-filled dev credentials in production)
   - login works
   - `/api/diagnostics` (admin) shows DB/storage/env checks
   - dashboard/calls/HRMS/finance basic flows
   - Finance: Finance Manager can record a payment as PENDING but cannot mark it RECEIVED; MD/CEO can
   - Settings → Users & Roles: create a test employee, sign in with the temp password, confirm forced password change

## Updates (after GitHub push)
1. `git pull`
2. `npm ci` (if deps changed)
3. Backup DB (see below)
4. `npm run db:precheck-external-ref` (if the update includes the Lead externalRef unique index and it is not yet applied)
5. `npx prisma migrate deploy` (safe additive migrations)
6. `npm run roles:sync` (idempotent; safe to re-run after role/permission changes)
7. `npm run build`
8. `pm2 restart dreamz-os`

## Backups (required)
### Database (daily)
- `pg_dump "$DATABASE_URL" -Fc -f /backups/dreamz_os_$(date +%F).dump`
- Keep 14 daily + 4 weekly backups off-server.
- Test restore monthly to a scratch DB (never overwrite production).

### Private uploads (.data/uploads)
- Backup `.data/uploads` with DB backups (same retention).
- Contains private documents/call recordings (if used). Restrict access.

### Restore drill (safe)
1. Create scratch DB (e.g. `dreamz_os_restore_test`).
2. Restore dump into scratch DB.
3. Verify counts for key tables (users, leads, cases, employees, call logs).
4. Drop scratch DB.

## Automation scheduler
- Preferred: server cron calling:
  - `POST https://dreamzpower.xyz/api/automations/scheduler` (or your canonical host)
  - Header: `x-automation-secret: $AUTOMATION_CRON_SECRET`
  - Body: `{"dryRun": false}`
- Rules with "require approval" are skipped by scheduler (manual approved run required in UI).

## Call tracking (official phones)
- CRM-side is ready (device registration + token + ingest APIs + dashboard/calls UI).
- Android APK is a separate build artifact (not built in this repo). Build/install only after consent/policy approval.
- Call log/duration/number/name sync is feasible with Android permissions. Auto call recording is OS/policy-restricted on many Android versions; treat as optional.

## Security checklist
- Strong `NEXTAUTH_SECRET` and `SENSITIVE_DATA_KEY`
- HTTPS only
- DB not public
- restrict server SSH
- rotate device tokens when employee/device changes
- review `/api/diagnostics` after deploy (no secrets shown)

