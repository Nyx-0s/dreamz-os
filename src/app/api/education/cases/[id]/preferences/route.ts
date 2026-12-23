import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';

const schema = z.object({ country: z.string().optional(), university: z.string().optional(), course: z.string().optional(), priority: z.coerce.number().int().optional() });
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('education.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const caseRec = await prisma.caseRecord.findUnique({ where: { id: id }, include: { education: true } });
    if (!caseRec) return bad('Case not found', 404);
    assertRecordAccess(user, caseRec.ownerId);
    const edu = caseRec.education || await prisma.educationCase.create({ data: { caseRecordId: id } });
    const pref = await prisma.universityPreference.create({ data: { educationCaseId: edu.id, ...parsed.data } });
    return ok({ preference: pref }, 201);
  } catch (e) { return handleApiError(e); }
}
