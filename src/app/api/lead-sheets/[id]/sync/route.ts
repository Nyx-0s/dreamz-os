import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin } from '@/lib/rbac';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { LeadSheetError } from '@/lib/xlsx';
import { syncLeadSheet } from '@/lib/lead-sheet-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/lead-sheets/[id]/sync
 * Re-read a Google-Sheet-linked sheet and bring in new rows as CRM leads.
 * Allowed for the Super Admin and the people granted this sheet (the same people who can see it):
 * syncing only reads the link the Super Admin configured, and only adds rows the viewer could
 * already see. Nothing is ever deleted or overwritten in CRM.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser();
    const admin = isSuperAdmin(user);

    const sheet = await prisma.leadSheet.findUnique({
      where: { id },
      select: {
        id: true, deletedAt: true, sourceType: true,
        access: { where: { userId: user.id }, select: { id: true } },
      },
    });
    if (!sheet || sheet.deletedAt) return bad('Sheet not found', 404);
    if (!admin && sheet.access.length === 0) return bad('Forbidden', 403);
    if (sheet.sourceType !== 'GOOGLE_SHEET') return bad('This sheet was uploaded as a file, not linked to a Google Sheet.', 400);

    const rl = await checkRateLimit({ key: rateLimitKey(req, `lead-sheets-sync:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Syncing too often — wait a minute and try again.', 429);

    try {
      const summary = await syncLeadSheet(id, { actorId: user.id });
      return ok({ summary });
    } catch (e) {
      if (e instanceof LeadSheetError) return bad(e.message, 400);
      throw e;
    }
  } catch (e) { return handleApiError(e); }
}
