import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { assertSameOrigin } from '@/lib/csrf';
import { getSessionUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { runMetaLeadWorkerBatch } from '@/lib/meta/processor';
import { auditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidCronRequest(req: NextRequest): boolean {
  const automationSecret = process.env.AUTOMATION_CRON_SECRET?.trim();
  const cronHeader = (req.headers.get('x-automation-secret') || '').trim();
  if (automationSecret && cronHeader && safeEquals(cronHeader, automationSecret)) {
    return true;
  }

  const vercelCronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (vercelCronSecret && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice('bearer '.length).trim();
    if (token && safeEquals(token, vercelCronSecret)) {
      return true;
    }
  }

  return false;
}

/**
 * GET handler for Vercel Cron (Authorization: Bearer $CRON_SECRET) or cron secret header.
 */
export async function GET(req: NextRequest) {
  try {
    if (!isValidCronRequest(req)) return bad('Unauthorized', 401);
    const summary = await runMetaLeadWorkerBatch({
      limit: 25,
      workerId: 'meta-vercel-cron',
    });
    await auditLog({
      actorId: null,
      action: 'RUN',
      entityType: 'MetaLeadWorker',
      entityId: 'cron',
      summary: `Cron processed Meta Lead queue (${summary.imported} imported, ${summary.duplicate} duplicate, ${summary.failed} failed, ${summary.requiresReview} review)`,
      after: summary,
    });
    return ok({ ok: true, ...summary });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    let actorId: string | null = null;
    let authorized = false;

    if (isValidCronRequest(req)) {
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
