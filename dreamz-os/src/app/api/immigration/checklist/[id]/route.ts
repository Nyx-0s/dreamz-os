import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.enum(['PENDING','RECEIVED','VERIFIED','REJECTED']).optional(), notes: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('immigration.*');
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.documentChecklistItem.findUnique({ where: { id: id } });
    if (!before) return bad('Not found', 404);
    if (before.caseId) {
      const caseRec = await prisma.caseRecord.findUnique({ where: { id: before.caseId } });
      if (!caseRec) return bad('Case not found', 404);
      assertRecordAccess(user, caseRec.ownerId);
    }
    const data: any = { ...parsed.data };
    if (data.status === 'RECEIVED') data.receivedAt = new Date();
    if (data.status === 'VERIFIED') data.verifiedAt = new Date();
    const item = await prisma.documentChecklistItem.update({ where: { id: id }, data });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'DocumentChecklistItem', entityId: item.id, summary: `Updated checklist ${item.title}`, before, after: data });
    return ok({ item });
  } catch (e) { return handleApiError(e); }
}
