import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.string().optional(), notes: z.string().optional(), dueDate: z.string().nullable().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('immigration.*');
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.applicationMilestone.findUnique({ where: { id: id } });
    if (!before) return bad('Not found', 404);
    if (before.caseId) {
      const caseRec = await prisma.caseRecord.findUnique({ where: { id: before.caseId } });
      if (!caseRec) return bad('Case not found', 404);
      assertRecordAccess(user, caseRec.ownerId);
    }
    const data: any = { ...parsed.data };
    if (data.dueDate) data.dueDate = new Date(data.dueDate);
    if (data.status === 'COMPLETED') data.completedAt = new Date();
    const milestone = await prisma.applicationMilestone.update({ where: { id: id }, data });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'ApplicationMilestone', entityId: milestone.id, summary: `Updated milestone ${milestone.name}`, before, after: data });
    return ok({ milestone });
  } catch (e) { return handleApiError(e); }
}
