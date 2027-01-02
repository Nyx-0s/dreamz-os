import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { isSheetColorConfigured } from '@/lib/google-sheet-colors';
import { SHEET_ROW_LEAD_SELECT, remarkUserIds, rowWorkPayload } from '@/lib/lead-sheet-work';

export const dynamic = 'force-dynamic';

/**
 * GET /api/lead-sheets/[id]
 * Full sheet (every column, every row) with the CRM lead each row became.
 * Allowed for Super Admin and the individual people granted this sheet — nobody else,
 * whatever their role (no crm.* required: the grant itself is the permission).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser();
    const admin = isSuperAdmin(user);

    const sheet = await prisma.leadSheet.findUnique({
      where: { id },
      include: {
        uploadedBy: { select: { id: true, name: true } },
        access: { select: { userId: true, user: { select: { id: true, name: true, email: true } } } },
      },
    });
    if (!sheet || sheet.deletedAt) return bad('Sheet not found', 404);
    const granted = sheet.access.some((a) => a.userId === user.id);
    if (!admin && !granted) return bad('Forbidden', 403);

    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(500, Math.max(1, Number(searchParams.get('limit') || 100)));
    const columns = Array.isArray(sheet.columns) ? (sheet.columns as string[]) : [];

    const allRows = await prisma.leadSheetRow.findMany({
      where: { sheetId: sheet.id },
      orderBy: { rowIndex: 'asc' },
      select: {
        id: true, rowIndex: true, data: true, format: true, leadId: true,
        // calling work done on the row inside CRM (remark + call tracking)
        remark: true, remarkAt: true, remarkById: true, calledAt: true, callCount: true,
        lead: { select: SHEET_ROW_LEAD_SELECT },
      },
    });

    const matched = q
      ? allRows.filter((r) => {
          const data = (r.data || {}) as Record<string, unknown>;
          return columns.some((c) => String(data[c] ?? '').toLowerCase().includes(q));
        })
      : allRows;
    const total = matched.length;
    const paged = matched.slice((page - 1) * limit, page * limit);

    // Names for "remark by" (one query for the page).
    const remarkIds = remarkUserIds(paged as any);
    const remarkUsers = remarkIds.length
      ? await prisma.user.findMany({ where: { id: { in: remarkIds } }, select: { id: true, name: true } })
      : [];
    const remarkUserName = new Map(remarkUsers.map((u) => [u.id, u.name]));

    return ok({
      sheet: {
        id: sheet.id, name: sheet.name, fileName: sheet.fileName, columns,
        rowCount: sheet.rowCount, leadsCreated: sheet.leadsCreated, createdAt: sheet.createdAt, uploadedBy: sheet.uploadedBy,
        sourceType: sheet.sourceType, sourceUrl: sheet.sourceUrl,
        lastSyncedAt: sheet.lastSyncedAt, lastSyncAttemptAt: sheet.lastSyncAttemptAt, lastSyncError: sheet.lastSyncError,
        colorsSyncedAt: sheet.colorsSyncedAt, colorsError: sheet.colorsError, colorsConfigured: isSheetColorConfigured(),
        // Who else has access is only shown to the Super Admin (who manages grants).
        access: admin ? sheet.access.map((a) => a.user) : undefined,
      },
      rows: paged.map((r) => rowWorkPayload(r, r.remarkById ? { id: r.remarkById, name: remarkUserName.get(r.remarkById) || 'Unknown' } : null)),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
      canManage: admin,
      // Only people who can actually open CRM get the lead links (grant alone doesn't unlock /leads).
      canOpenCrm: admin || hasPermission(user, 'crm.*'),
    });
  } catch (e) { return handleApiError(e); }
}

/**
 * DELETE /api/lead-sheets/[id]  (Super Admin only)
 * Archives the sheet and every lead that came from it. Nothing is hard-deleted, so the
 * audit trail and person records stay intact.
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireUser();
    if (!isSuperAdmin(user)) return bad('Only the Super Admin can remove a sheet', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);

    const sheet = await prisma.leadSheet.findUnique({ where: { id }, select: { id: true, name: true, deletedAt: true } });
    if (!sheet || sheet.deletedAt) return bad('Sheet not found', 404);

    const now = new Date();
    const archived = await prisma.$transaction([
      prisma.lead.updateMany({ where: { sheetId: id, deletedAt: null }, data: { deletedAt: now, status: 'ARCHIVED' } }),
      prisma.leadSheet.update({ where: { id }, data: { deletedAt: now } }),
      prisma.leadSheetAccess.deleteMany({ where: { sheetId: id } }),
    ]);

    await auditLog({
      actorId: user.id, action: 'ARCHIVE', entityType: 'LeadSheet', entityId: id,
      summary: `Removed lead sheet "${sheet.name}" and archived ${archived[0].count} of its leads`,
      after: { sheetId: id, archivedLeads: archived[0].count },
    });
    return ok({ success: true, archivedLeads: archived[0].count });
  } catch (e) { return handleApiError(e); }
}
