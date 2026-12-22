import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { prisma } from '@/lib/prisma';
import fs from 'fs';
import path from 'path';

export async function GET() {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*') && !hasPermission(user, 'admin.*')) return bad('Forbidden', 403);

    const checks: any = { ok: true, time: new Date().toISOString() };

    // DB
    try { await prisma.$queryRaw`SELECT 1`; checks.db = { ok: true }; } catch (e:any) { checks.db = { ok: false, error: e?.message || 'DB error' }; checks.ok = false; }

    // storage
    try {
      const root = path.join(process.cwd(), process.env.LOCAL_STORAGE_PATH || '.data/uploads');
      fs.mkdirSync(root, { recursive: true });
      const test = path.join(root, '.write-test');
      fs.writeFileSync(test, 'ok'); fs.unlinkSync(test);
      checks.storage = { ok: true, path: process.env.LOCAL_STORAGE_PATH || '.data/uploads' };
    } catch (e:any) { checks.storage = { ok: false, error: e?.message || 'storage error' }; checks.ok = false; }

    // env/integrations presence (no secrets leaked)
    const env = (k:string) => !!process.env[k] && String(process.env[k]).trim().length > 0;
    checks.env = {
      NEXTAUTH_SECRET: env('NEXTAUTH_SECRET'),
      DATABASE_URL: env('DATABASE_URL'),
      SENSITIVE_DATA_KEY: env('SENSITIVE_DATA_KEY'),
      AUTOMATION_CRON_SECRET: env('AUTOMATION_CRON_SECRET'),
      GOOGLE_CLIENT_ID: env('GOOGLE_CLIENT_ID'),
      GOOGLE_CLIENT_SECRET: env('GOOGLE_CLIENT_SECRET'),
      GOOGLE_REFRESH_TOKEN: env('GOOGLE_REFRESH_TOKEN'),
      WHATSAPP_TOKEN: env('WHATSAPP_TOKEN'),
      WHATSAPP_PHONE_NUMBER_ID: env('WHATSAPP_PHONE_NUMBER_ID'),
      SMTP_HOST: env('SMTP_HOST') || env('EMAIL_SERVER_HOST'),
      SMTP_USER: env('SMTP_USER') || env('EMAIL_SERVER_USER'),
      META_APP_ID: env('META_APP_ID'),
      META_APP_SECRET: env('META_APP_SECRET'),
      META_SYSTEM_USER_ACCESS_TOKEN: env('META_SYSTEM_USER_ACCESS_TOKEN'),
      META_WEBHOOK_VERIFY_TOKEN: env('META_WEBHOOK_VERIFY_TOKEN'),
      META_PAGE_ID: env('META_PAGE_ID'),
      META_AD_ACCOUNT_ID: env('META_AD_ACCOUNT_ID'),
      DREAMZ_INTELLIGENCE_API_KEY: env('DREAMZ_INTELLIGENCE_API_KEY'),
    };
    checks.integrations = {
      google: { configured: checks.env.GOOGLE_CLIENT_ID && checks.env.GOOGLE_CLIENT_SECRET, note: 'OAuth credentials presence only; live verification requires authorized test.' },
      metaLeadAds: {
        implemented: true,
        configured: checks.env.META_APP_ID && checks.env.META_APP_SECRET && checks.env.META_SYSTEM_USER_ACCESS_TOKEN && checks.env.META_WEBHOOK_VERIFY_TOKEN,
        verifyTokenConfigured: checks.env.META_WEBHOOK_VERIFY_TOKEN,
        hasSystemUserToken: checks.env.META_SYSTEM_USER_ACCESS_TOKEN,
        intelligenceBoundaryConfigured: checks.env.DREAMZ_INTELLIGENCE_API_KEY,
        businessVerificationStatus: 'IN_REVIEW',
        note: 'Durable Meta Lead Ads intake ready at /api/integrations/meta/leads. Admin status at /settings/integrations/meta. Live authorization & Page leadgen subscription remain pending until verified.',
      },
      whatsapp: { configured: checks.env.WHATSAPP_TOKEN && checks.env.WHATSAPP_PHONE_NUMBER_ID, note: 'Official WhatsApp Business Platform only. No unofficial automation.' },
      email: { configured: checks.env.SMTP_HOST && checks.env.SMTP_USER, note: 'SMTP/Google Workspace credentials presence only; live send requires credentials.' },
      callTracking: { configured: true, note: 'CRM-side device token ingest/list/stats ready. Android APK is a separate build.' },
      automations: { configured: true, schedulerSecretConfigured: checks.env.AUTOMATION_CRON_SECRET, note: 'Scheduler endpoint requires x-automation-secret when AUTOMATION_CRON_SECRET is set.' },
    };

    // counts (safe summaries)
    const [users, employees, devices, callLogs] = await Promise.all([
      prisma.user.count(),
      prisma.employee.count({ where: { deletedAt: null } }),
      (prisma as any).employeeDevice.count().catch(()=>0),
      (prisma as any).callLog.count().catch(()=>0),
    ]);
    checks.counts = { users, employees, devices, callLogs };

    return ok(checks);
  } catch (e) { return handleApiError(e); }
}


