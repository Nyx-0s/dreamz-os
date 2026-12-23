import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ applicationNo: z.string().optional(), country: z.string().optional(), visaCategory: z.string().optional(), status: z.string().optional(), notes: z.string().optional(), submittedAt: z.string().optional() });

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
    const data: any = { ...parsed.data };
    if (data.submittedAt) data.submittedAt = new Date(data.submittedAt);
    const app = await prisma.visaApplication.create({ data: { immigrationCaseId: imm.id, ...data } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'VisaApplication', entityId: app.id, summary: `Added visa application for case ${id}`, after: data });
    return ok({ application: app }, 201);
  } catch (e) { return handleApiError(e); }
}
