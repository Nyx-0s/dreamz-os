import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin, type SessionUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import {
  LEAD_STATUS_VALUES, SHEET_ROW_LEAD_SELECT, rowWorkPayload,
} from '@/lib/lead-sheet-work';

export const dynamic = 'force-dynamic';

const MAX_CELL_CHARS = 2000;

/**
 * A row can be worked by anyone who can open the sheet: the Super Admin, or a person personally
 * granted access to this sheet. No crm.* or calls.* permission is needed — the grant is the permission.
 */
async function loadRowForUser(user: SessionUser, sheetId: string, rowId: string) {
  const admin = isSuperAdmin(user);
  const sheet = await prisma.leadSheet.findUnique({
    where: { id: sheetId },
    select: { id: true, name: true, columns: true, deletedAt: true, access: { select: { userId: true } } },
  });
  if (!sheet || sheet.deletedAt) return { error: bad('Sheet not found', 404) } as const;
  if (!admin && !sheet.access.some((a) => a.userId === user.id)) return { error: bad('Forbidden', 403) } as const;
  const row = await prisma.leadSheetRow.findFirst({
    where: { id: rowId, sheetId: sheet.id },
    include: { lead: { select: SHEET_ROW_LEAD_SELECT } },
  });
  if (!row) return { error: bad('Row not found', 404) } as const;
  const columns = Array.isArray(sheet.columns) ? (sheet.columns as string[]) : [];
  return { sheet, row, columns } as const;
}

const patchSchema = z.object({
  status: z.enum(LEAD_STATUS_VALUES).optional(),
  remark: z.string().max(MAX_CELL_CHARS).nullable().optional(),
  followUpAt: z.string().max(40).nullable().optional(),
  data: z.record(z.string(), z.string().max(MAX_CELL_CHARS).nullable()).optional(),
});

/** "YYYY-MM-DD" (IST day) -> 10:00 AM IST, or any valid date string -> Date; null clears. */
function parseFollowUp(raw: string | null | undefined): Date | null | 'INVALID' {
  if (raw === null || raw === undefined || raw === '') return null;
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T04:30:00.000Z`);
    return Number.isNaN(d.getTime()) ? 'INVALID' : d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? 'INVALID' : d;
}

/**
 * PATCH /api/lead-sheets/[id]/rows/[rowId]
 * Work a sheet row from inside the CRM:
 *   { status?, remark?, followUpAt?, data? }
 * - status      updates the linked CRM lead's status (NEW / CONTACTED / QUALIFIED / CONVERTED / LOST)
 * - remark      saves the row's calling remark (who + when is recorded)
 * - followUpAt  sets the linked CRM lead's next follow-up date (YYYY-MM-DD in IST, or null to clear)
 * - data        edits sheet cells ({ "<column header>": "value" }); only columns on this sheet are kept
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; rowId: string }> }) {
  try {
    const { id, rowId } = await params;
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);

    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const body = parsed.data;
    const touched = ['status', 'remark', 'followUpAt', 'data'].filter((k) => (body as any)[k] !== undefined);
    if (touched.length === 0) return bad('Nothing to update', 400);

    const found = await loadRowForUser(user, id, rowId);
    if ('error' in found) return found.error;
    const { sheet, row, columns } = found;
    const now = new Date();

    const rowUpdate: Record<string, unknown> = {};
    const leadUpdate: Record<string, unknown> = {};
    const changed: string[] = [];

    // ---- status -> the linked CRM lead ----
    if (body.status !== undefined) {
      if (!row.leadId || !row.lead) return bad('This sheet row is not linked to a CRM lead, so it has no status.', 400);
      if (row.lead.deletedAt) return bad('This lead is archived in CRM. Restore it first if you want to change its status.', 409);
      if (row.lead.status !== body.status) {
        leadUpdate.status = body.status;
        if (body.status === 'CONVERTED') leadUpdate.convertedAt = now;
        changed.push(`status ${row.lead.status} → ${body.status}`);
      }
    }

    // ---- follow-up -> the linked CRM lead ----
    if (body.followUpAt !== undefined) {
      const when = parseFollowUp(body.followUpAt);
      if (when === 'INVALID') return bad('Follow-up date is not a valid date.', 400);
      if (!row.leadId || !row.lead) return bad('This sheet row is not linked to a CRM lead, so it has no follow-up date.', 400);
      if (row.lead.deletedAt) return bad('This lead is archived in CRM. Restore it first if you want to change its follow-up.', 409);
      leadUpdate.nextFollowUpAt = when;
      changed.push(when ? `follow-up ${when.toISOString().slice(0, 10)}` : 'follow-up cleared');
    }

    // ---- remark -> the sheet row ----
    if (body.remark !== undefined) {
      const text = (body.remark ?? '').trim();
      rowUpdate.remark = text || null;
      rowUpdate.remarkAt = text ? now : null;
      rowUpdate.remarkById = text ? user.id : null;
      changed.push(text ? 'remark updated' : 'remark cleared');
    }

    // ---- sheet cells -> row.data (merge, only real columns) ----
    if (body.data !== undefined) {
      const allowed = new Set(columns);
      const stored = (row.data || {}) as Record<string, unknown>;
      const nextData: Record<string, unknown> = { ...stored };
      const cells: string[] = [];
      for (const [col, raw] of Object.entries(body.data)) {
        if (!allowed.has(col)) continue; // never invent columns
        const value = raw === null || raw === undefined ? '' : String(raw);
        if (String(nextData[col] ?? '') === value) continue;
        nextData[col] = value;
        cells.push(col);
      }
      if (cells.length > 0) {
        rowUpdate.data = nextData;
        changed.push(`edited ${cells.map((c) => `"${c}"`).join(', ')}`);
      }
    }

    if (Object.keys(leadUpdate).length === 0 && Object.keys(rowUpdate).length === 0) {
      // Nothing actually changed — return the row as it is (another tab may already have saved the same value).
      const remarkBy = row.remarkById
        ? await prisma.user.findUnique({ where: { id: row.remarkById }, select: { id: true, name: true } })
        : null;
      return ok({ row: rowWorkPayload(row, remarkBy), changed: [] });
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (Object.keys(leadUpdate).length > 0 && row.leadId) {
        await tx.lead.update({ where: { id: row.leadId }, data: leadUpdate as any });
      }
      return tx.leadSheetRow.update({
        where: { id: row.id },
        data: rowUpdate as any,
        include: { lead: { select: SHEET_ROW_LEAD_SELECT } },
      });
    });

    const remarkBy = updated.remarkById
      ? await prisma.user.findUnique({ where: { id: updated.remarkById }, select: { id: true, name: true } })
      : null;

    await auditLog({
      actorId: user.id, action: 'UPDATE', entityType: 'LeadSheetRow', entityId: updated.id,
      summary: `Sheet "${sheet.name}" row ${updated.rowIndex + 2}: ${changed.join(', ')}`,
      before: { status: row.lead?.status ?? null, remark: row.remark ?? null, nextFollowUpAt: row.lead?.nextFollowUpAt ?? null },
      after: { ...leadUpdate, remark: updated.remark ?? null },
    });

    return ok({ row: rowWorkPayload(updated, remarkBy), changed });
  } catch (e) { return handleApiError(e); }
}
