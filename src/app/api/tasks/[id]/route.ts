import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  status: z.enum(['OPEN','IN_PROGRESS','DONE','CANCELLED']).optional(),
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  dueAt: z.string().nullable().optional(),
  assigneeId: z.string().nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('crm.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.task.findUnique({ where: { id: params.id } });
    if (!before) return bad('Task not found', 404);
    if (before.leadId) { const lead = await prisma.lead.findUnique({ where: { id: before.leadId } }); if (lead) assertRecordAccess(user, lead.ownerId); }
    if (before.caseId) { const c = await prisma.caseRecord.findUnique({ where: { id: before.caseId } }); if (c) assertRecordAccess(user, c.ownerId); }
    const data: any = { ...parsed.data };
    if (data.dueAt) data.dueAt = new Date(data.dueAt);
    if (data.dueAt === null) data.dueAt = null;
    if (data.status === 'DONE') data.completedAt = new Date();
    const task = await prisma.task.update({ where: { id: params.id }, data });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'Task', entityId: task.id, summary: `Updated task ${task.title}`, before, after: data });
    return ok({ task });
  } catch (e) { return handleApiError(e); }
}
