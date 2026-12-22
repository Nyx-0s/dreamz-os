import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { assertSameOrigin } from '@/lib/csrf';
import { getSessionUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { runMetaLeadWorkerBatch } from '@/lib/meta/processor';
import { auditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function isValidCronSecret(header: string): boolean {
  const expected = process.env.AUTOMATION_CRON_SECRET?.trim();
  if (!expected || !header) return false;
  const a = Buffer.from(header, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  try {
    const cronHeader = req.headers.get('x-automation-secret') || '';
    let actorId: string | null = null;
    let authorized = false;

    if (isValidCronSecret(cronHeader)) {
      authorized = true;
      actorId = 'worker-cron';
    } else {
      assertSameOrigin(req);
      const user = await getSessionUser();
      if (user && (isManagerRole(user) || hasPermission(user, 'settings.*') || hasPermission(user, 'admin.*'))) {
        authorized = true;
        actorId = user.id;
      }
    }

    if (!authorized) return bad('Unauthorized', 401);

    const body = await req.json().catch(() => ({}));
    const limit = typeof body?.limit === 'number' ? Math.min(Math.max(body.limit, 1), 100) : 20;
    const summary = await runMetaLeadWorkerBatch({
      limit,
      workerId: actorId === 'worker-cron' ? 'meta-cron-worker' : 'meta-manual-worker',
    });

    await auditLog({
      actorId: actorId === 'worker-cron' ? null : actorId,
      action: 'RUN',
      entityType: 'MetaLeadWorker',
      entityId: 'batch',
      summary: `Processed Meta Lead queue (${summary.imported} imported, ${summary.duplicate} duplicate, ${summary.failed} failed, ${summary.requiresReview} review)`,
      after: summary,
    });

    return ok({ ok: true, ...summary });
  } catch (e) {
    return handleApiError(e);
  }
}
