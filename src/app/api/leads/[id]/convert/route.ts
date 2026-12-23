import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  pipelineId: z.string().optional(),
  title: z.string().optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const body = await req.json().catch(() => ({}));
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());

    const lead = await prisma.lead.findUnique({ where: { id: id }, include: { person: true } });
    if (!lead || lead.deletedAt) return bad('Lead not found', 404);
    assertRecordAccess(user, lead.ownerId);

    const pipeline = parsed.data.pipelineId
      ? await prisma.pipeline.findUnique({ where: { id: parsed.data.pipelineId }, include: { stages: { orderBy: { order: 'asc' } } } })
      : await prisma.pipeline.findFirst({ where: { vertical: lead.vertical, isActive: true }, include: { stages: { orderBy: { order: 'asc' } } } });
    if (!pipeline) return bad('No pipeline found for this vertical. Create/configure a pipeline first.', 400);
    const firstStage = pipeline.stages[0];
    if (!firstStage) return bad('Pipeline has no stages', 400);

    const title = parsed.data.title || `${lead.person.firstName} ${lead.person.lastName || ''} - ${lead.interestedService || lead.vertical}`.trim();

    const result = await prisma.$transaction(async (tx) => {
      const record = await tx.caseRecord.create({
        data: {
          pipelineId: pipeline.id,
          currentStageId: firstStage.id,
          personId: lead.personId,
          leadId: lead.id,
          ownerId: lead.ownerId || user.id,
          orgUnitId: lead.orgUnitId,
          vertical: lead.vertical,
          title,
          status: 'OPEN',
          notes: lead.notes,
        },
        include: { person: true, pipeline: true, currentStage: true },
      });
      await tx.caseStageHistory.create({ data: { caseId: record.id, toStageId: firstStage.id, changedById: user.id, reason: 'Created from lead conversion' } });
      await tx.lead.update({ where: { id: lead.id }, data: { status: 'CONVERTED', convertedAt: lead.convertedAt || new Date() } });
      return record;
    });

    await auditLog({ actorId: user.id, action: 'CONVERT', entityType: 'Lead', entityId: lead.id, summary: `Converted lead to case ${result.id}`, after: { caseId: result.id, pipelineId: pipeline.id } });
    return ok({ case: result }, 201);
  } catch (e) { return handleApiError(e); }
}
