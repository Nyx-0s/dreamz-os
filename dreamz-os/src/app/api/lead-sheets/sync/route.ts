import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { auditLog } from '@/lib/audit';
import { LeadSheetError } from '@/lib/xlsx';
import { syncLeadSheet } from '@/lib/lead-sheet-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`; the same secret can be sent as x-automation-secret. */
function isAuthorizedCron(req: NextRequest): boolean {
  const automationSecret = process.env.AUTOMATION_CRON_SECRET?.trim();
  const automationHeader = (req.headers.get('x-automation-secret') || '').trim();
  if (automationSecret && automationHeader && safeEquals(automationHeader, automationSecret)) return true;

  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (cronSecret && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice('bearer '.length).trim();
    if (token && safeEquals(token, cronSecret)) return true;
  }
  return false;
}

/**
 * GET /api/lead-sheets/sync  (cron only: Authorization: Bearer $CRON_SECRET)
 * Daily background refresh of every live Google-Sheet-linked lead sheet. New rows become CRM
 * leads; existing leads are never changed or deleted. Up to 10 sheets per run.
 */
export async function GET(req: NextRequest) {
  try {
    if (!isAuthorizedCron(req)) return bad('Unauthorized', 401);

    const sheets = await prisma.leadSheet.findMany({
      where: { deletedAt: null, sourceType: 'GOOGLE_SHEET', sourceSheetId: { not: null } },
      orderBy: { createdAt: 'asc' },
      take: 10,
      select: { id: true, name: true },
    });

    let added = 0;
    let updated = 0;
    const failed: { id: string; error: string }[] = [];
    for (const s of sheets) {
      try {
        const summary = await syncLeadSheet(s.id, { actorId: null });
        added += summary.added;
        updated += summary.updated;
      } catch (e) {
        failed.push({ id: s.id, error: e instanceof LeadSheetError ? e.message : 'Sync failed' });
      }
    }

    if (sheets.length > 0) {
      await auditLog({
        actorId: null, action: 'RUN', entityType: 'LeadSheet', entityId: 'cron',
        summary: `Cron synced ${sheets.length} linked lead sheet${sheets.length === 1 ? '' : 's'}: ${added} new leads, ${updated} rows updated, ${failed.length} failed`,
        after: { sheets: sheets.length, added, updated, failed: failed.length },
      }).catch(() => null);
    }

    return ok({ ok: true, sheets: sheets.length, added, updated, failed: failed.length });
  } catch (e) { return handleApiError(e); }
}
