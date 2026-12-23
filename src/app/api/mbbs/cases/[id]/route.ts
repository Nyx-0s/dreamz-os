import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ preferredCountry: z.string().optional().nullable(), preferredUniversity: z.string().optional().nullable(), intake: z.string().optional().nullable(), budgetRange: z.string().optional().nullable(), visaStatus: z.string().optional().nullable(), enrollmentStatus: z.string().optional().nullable() });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    await requirePermission('mbbs.*');
    const rec = await prisma.caseRecord.findUnique({ where: { id: id }, include: { mbbs: { include: { preferences: true, applications: { include: { offerLetters: true }, orderBy: { createdAt: 'desc' } }, milestones: true } }, person: true, checklistItems: { orderBy: { createdAt: 'asc' } }, milestones: { orderBy: { dueDate: 'asc' } }, appointments: { orderBy: { startsAt: 'desc' } } } });
    if (!rec) return bad('Case not found', 404);
    return ok({ case: rec });
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('mbbs.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const caseRec = await prisma.caseRecord.findUnique({ where: { id: id } });
    if (!caseRec) return bad('Case not found', 404);
    assertRecordAccess(user, caseRec.ownerId);
    const mbbs = await prisma.mbbsCase.upsert({ where: { caseRecordId: id }, update: parsed.data, create: { caseRecordId: id, ...parsed.data } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'MbbsCase', entityId: mbbs.id, summary: `Updated MBBS case ${id}`, after: parsed.data });
    return ok({ mbbs });
  } catch (e) { return handleApiError(e); }
}
