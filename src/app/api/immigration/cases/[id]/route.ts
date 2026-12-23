import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  country: z.string().optional().nullable(),
  visaCategory: z.string().optional().nullable(),
  purpose: z.string().optional().nullable(),
  eligibilityStatus: z.string().optional().nullable(),
  eligibilityNotes: z.string().optional().nullable(),
  applicationStatus: z.string().optional().nullable(),
  decisionStatus: z.string().optional().nullable(),
  decisionDate: z.string().optional().nullable(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    await requirePermission('immigration.*');
    const rec = await prisma.caseRecord.findUnique({ where: { id: id }, include: { immigration: { include: { assessments: { orderBy: { assessedAt: 'desc' } }, applications: { include: { milestones: true }, orderBy: { createdAt: 'desc' } } } }, person: true, currentStage: true, pipeline: true, appointments: { orderBy: { startsAt: 'desc' } }, tasks: { orderBy: { createdAt: 'desc' } }, checklistItems: { orderBy: { createdAt: 'asc' } }, milestones: { orderBy: { dueDate: 'asc' } }, interactions: { orderBy: { occurredAt: 'desc' }, take: 50 } } });
    if (!rec) return bad('Case not found', 404);
    return ok({ case: rec });
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('immigration.*');
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const caseRec = await prisma.caseRecord.findUnique({ where: { id: id } });
    if (!caseRec) return bad('Case not found', 404);
    assertRecordAccess(user, caseRec.ownerId);
    const data: any = { ...parsed.data };
    if (data.decisionDate) data.decisionDate = new Date(data.decisionDate);
    const imm = await prisma.immigrationCase.upsert({
      where: { caseRecordId: id },
      update: data,
      create: { caseRecordId: id, ...data },
    });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'ImmigrationCase', entityId: imm.id, summary: `Updated immigration case ${id}`, after: data });
    return ok({ immigration: imm });
  } catch (e) { return handleApiError(e); }
}
