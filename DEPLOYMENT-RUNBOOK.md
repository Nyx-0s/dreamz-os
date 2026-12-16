# Dreamz OS Deployment & Backup Runbook

## Target
- Domain: `os.dreamzpower.xyz` (Dreamz Power, Rohtak)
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
1. Point DNS: `A` record `os` -> server IP.
2. Clone repo: `git clone https://github.com/Nyx-0s/dreamz-os.git`
3. Create `.env` from `.env.example` and set real values:
   - `DATABASE_URL`
   - `NEXTAUTH_URL=https://os.dreamzpower.xyz`
   - `NEXTAUTH_SECRET` (strong random)
   - `SENSITIVE_DATA_KEY` (32-byte key)
   - `LOCAL_STORAGE_PATH=.data/uploads` (on persistent disk)
   - optional: `AUTOMATION_CRON_SECRET`, Google/WhatsApp/SMTP creds
4. Install/build:
   - `npm ci`
   - `npx prisma migrate deploy`  (**additive only; never reset**)
   - `npm run build`
5. Start app:
   - PM2: `pm2 start npm --name dreamz-os -- start -- -p 3000`
   - or Dockerized Node process (preferred for reproducibility)
6. Nginx reverse proxy to `127.0.0.1:3000`; enable HTTPS.
7. Verify:
   - `/login` loads
   - login works
   - `/api/diagnostics` (admin) shows DB/storage/env checks
   - dashboard/calls/HRMS/finance basic flows

## Updates (after GitHub push)
1. `git pull`
2. `npm ci` (if deps changed)
3. `npx prisma migrate deploy` (safe additive migrations)
4. `npm run build`
5. `pm2 restart dreamz-os`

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
  - `POST https://os.dreamzpower.xyz/api/automations/scheduler`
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

