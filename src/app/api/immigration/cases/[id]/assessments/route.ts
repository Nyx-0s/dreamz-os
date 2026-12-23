import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ result: z.string().optional(), score: z.number().int().optional(), notes: z.string().optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('immigration.*');
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const caseRec = await prisma.caseRecord.findUnique({ where: { id: id }, include: { immigration: true } });
    if (!caseRec) return bad('Case not found', 404);
    assertRecordAccess(user, caseRec.ownerId);
    const imm = caseRec.immigration || await prisma.immigrationCase.create({ data: { caseRecordId: id } });
    const assessment = await prisma.eligibilityAssessment.create({ data: { immigrationCaseId: imm.id, assessorId: user.id, ...parsed.data } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'EligibilityAssessment', entityId: assessment.id, summary: `Added eligibility assessment for case ${id}`, after: parsed.data });
    return ok({ assessment }, 201);
  } catch (e) { return handleApiError(e); }
}
