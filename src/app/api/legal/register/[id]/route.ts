import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { assertSameOrigin } from '@/lib/csrf';
import { auditLog } from '@/lib/audit';
import { EXPIRY_DATE_RE, LEGAL_FILE_SUMMARY, LEGAL_STATUSES, parseExpiryDate } from '@/lib/legal-vault';

// Edit one legal-register entry: status, expiry/renewal date, notes, and the attached file.

const patchSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  category: z.string().trim().max(60).optional(),
  status: z.enum(LEGAL_STATUSES).optional(),
  expiryDate: z.string().regex(EXPIRY_DATE_RE).nullable().optional(),
  notes: z.string().trim().max(600).nullable().optional(),
  fileId: z.string().min(1).nullable().optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const user = await requirePermission('admin.*');
    assertSameOrigin(req);

    const body = await req.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return bad('Invalid change: check the status, date (YYYY-MM-DD) and notes', 400);
    const input = parsed.data;

    const { id } = await params;
    const item = await prisma.legalRegisterItem.findUnique({ where: { id } });
    if (!item) return bad('Register entry not found', 404);

    const data: Record<string, unknown> = { updatedById: user.id };
    if (input.title !== undefined) data.title = input.title;
    if (input.category !== undefined) data.category = input.category || 'Other';
    if (input.notes !== undefined) data.notes = input.notes || null;
    if (input.expiryDate !== undefined) data.expiryDate = parseExpiryDate(input.expiryDate) ?? null;

    let nextStatus: string = input.status ?? item.status;

    if (input.fileId !== undefined) {
      if (input.fileId === null) {
        data.fileId = null;
        if (nextStatus === 'ON_FILE') nextStatus = 'REQUIRED';
      } else {
        const file = await prisma.legalFile.findUnique({ where: { id: input.fileId }, select: { id: true, title: true } });
        if (!file) return bad('File not found in the vault', 404);
        const holder = await prisma.legalRegisterItem.findUnique({ where: { fileId: file.id }, select: { id: true, title: true } });
        if (holder && holder.id !== item.id) return bad(`That file is already attached to "${holder.title}"`, 409);
        data.fileId = file.id;
        // Attaching a document to an entry that was still "needed" marks it as on file.
        if (nextStatus === 'REQUIRED' && input.status === undefined) nextStatus = 'ON_FILE';
      }
    }
    if (input.status !== undefined) data.status = input.status;
    else if (nextStatus !== item.status) data.status = nextStatus;

    const updated = await prisma.legalRegisterItem.update({
      where: { id: item.id },
      data: data as any,
      include: { file: { select: LEGAL_FILE_SUMMARY } },
    });

    await auditLog({
      actorId: user.id,
      action: 'UPDATE_LEGAL_REGISTER_ITEM',
      entityType: 'LegalRegisterItem',
      entityId: item.id,
      summary: `Updated legal register entry "${updated.title}"`,
      before: { status: item.status, expiryDate: item.expiryDate, fileId: item.fileId, title: item.title, notes: item.notes },
      after: { status: updated.status, expiryDate: updated.expiryDate, fileId: updated.fileId, title: updated.title, notes: updated.notes },
    });
    return ok({ item: updated });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  try {
    const user = await requirePermission('admin.*');
    assertSameOrigin(req);
    const { id } = await params;
    const item = await prisma.legalRegisterItem.findUnique({ where: { id }, select: { id: true, title: true, category: true, status: true, fileId: true } });
    if (!item) return bad('Register entry not found', 404);
    // The attached file stays in the vault; only the register entry is removed.
    await prisma.legalRegisterItem.delete({ where: { id: item.id } });
    await auditLog({
      actorId: user.id,
      action: 'DELETE_LEGAL_REGISTER_ITEM',
      entityType: 'LegalRegisterItem',
      entityId: item.id,
      summary: `Removed "${item.title}" from the legal register`,
      before: item,
    });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}
