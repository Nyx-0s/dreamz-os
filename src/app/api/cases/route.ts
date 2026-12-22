import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, crmScopeWhere } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const createSchema = z.object({
  pipelineId: z.string().min(1),
  personId: z.string().min(1),
  leadId: z.string().optional(),
  vertical: z.string().min(1),
  title: z.string().min(1),
  notes: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { searchParams } = new URL(req.url);
    const vertical = searchParams.get('vertical') || undefined;
    const cases = await prisma.caseRecord.findMany({
      where: { deletedAt: null, ...(await crmScopeWhere(user)), ...(vertical ? { vertical } : {}) },
      include: { person: true, owner: true, pipeline: true, currentStage: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return ok({ cases });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const firstStage = await prisma.pipelineStage.findFirst({ where: { pipelineId: d.pipelineId }, orderBy: { order: 'asc' } });
    const record = await prisma.caseRecord.create({
      data: { pipelineId: d.pipelineId, personId: d.personId, leadId: d.leadId || null, ownerId: user.id, vertical: d.vertical, title: d.title, notes: d.notes, currentStageId: firstStage?.id, status: 'OPEN' },
      include: { person: true, pipeline: true, currentStage: true },
    });
    if (firstStage) {
      await prisma.caseStageHistory.create({ data: { caseId: record.id, toStageId: firstStage.id, changedById: user.id, reason: 'Case created' } });
    }
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'CaseRecord', entityId: record.id, summary: `Created case ${record.title}`, after: { vertical: d.vertical } });
    return ok({ case: record }, 201);
  } catch (e) { return handleApiError(e); }
}
