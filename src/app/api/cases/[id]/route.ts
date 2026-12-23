import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertCrmRecordAccess, canAssignWork } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const updateSchema = z.object({
  title: z.string().min(1).optional(),
  notes: z.string().optional().nullable(),
  status: z.enum(['OPEN','IN_PROGRESS','ON_HOLD','COMPLETED','CANCELLED']).optional(),
  priority: z.string().optional().nullable(),
  ownerId: z.string().optional().nullable(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const record = await prisma.caseRecord.findUnique({
      where: { id: id },
      include: { person: true, owner: true, pipeline: { include: { stages: { orderBy: { order: 'asc' } } } }, currentStage: true, stageHistory: { include: { fromStage: true, toStage: true }, orderBy: { createdAt: 'desc' } }, tasks: { orderBy: { createdAt: 'desc' } }, interactions: { orderBy: { occurredAt: 'desc' }, take: 50 }, appointments: { orderBy: { startsAt: 'desc' } } },
    });
    if (!record || record.deletedAt) return bad('Case not found', 404);
    await assertCrmRecordAccess(user, record.ownerId);
    return ok({ case: record });
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.caseRecord.findUnique({ where: { id: id } });
    if (!before) return bad('Case not found', 404);
    await assertCrmRecordAccess(user, before.ownerId);
    // Reassigning a case to another employee is a manager / Team Leader action.
    if (parsed.data.ownerId !== undefined && parsed.data.ownerId !== before.ownerId) {
      if (!canAssignWork(user)) return bad('Only a manager or Team Leader can reassign a case', 403);
      if (parsed.data.ownerId) {
        const target = await prisma.user.findFirst({ where: { id: parsed.data.ownerId, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
        if (!target) return bad('Owner not found or not active', 400);
      }
    }
    const updated = await prisma.caseRecord.update({ where: { id: id }, data: parsed.data, include: { person: true, currentStage: true, owner: true } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'CaseRecord', entityId: id, summary: `Updated case ${updated.title}`, before, after: parsed.data });
    return ok({ case: updated });
  } catch (e) { return handleApiError(e); }
}
