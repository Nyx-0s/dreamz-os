import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ toStageId: z.string().min(1), reason: z.string().optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const record = await prisma.caseRecord.findUnique({ where: { id: id }, include: { pipeline: { include: { stages: true } } } });
    if (!record || record.deletedAt) return bad('Case not found', 404);
    assertRecordAccess(user, record.ownerId);
    const toStage = record.pipeline.stages.find(s => s.id === parsed.data.toStageId);
    if (!toStage) return bad('Invalid stage for this pipeline', 400);

    const fromStageId = record.currentStageId;
    const status = toStage.isWon ? 'COMPLETED' : toStage.isLost ? 'CANCELLED' : 'IN_PROGRESS';
    const updated = await prisma.$transaction(async (tx) => {
      const c = await tx.caseRecord.update({ where: { id: record.id }, data: { currentStageId: toStage.id, status, closedAt: toStage.isTerminal ? new Date() : null } });
      await tx.caseStageHistory.create({ data: { caseId: record.id, fromStageId, toStageId: toStage.id, changedById: user.id, reason: parsed.data.reason } });
      return c;
    });

    await auditLog({ actorId: user.id, action: 'STAGE_CHANGE', entityType: 'CaseRecord', entityId: record.id, summary: `Moved case to ${toStage.name}`, before: { stageId: fromStageId }, after: { stageId: toStage.id, status } });
    return ok({ case: updated, stage: toStage });
  } catch (e) { return handleApiError(e); }
}
