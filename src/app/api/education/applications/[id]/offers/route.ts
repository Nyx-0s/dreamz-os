import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ type: z.string().optional(), status: z.string().optional(), notes: z.string().optional() });
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('education.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const app = await prisma.universityApplication.findUnique({ where: { id: id }, include: { educationCase: { include: { caseRecord: true } } } });
    if (!app || !app.educationCase) return bad('Application not found', 404);
    assertRecordAccess(user, app.educationCase.caseRecord.ownerId);
    const offer = await prisma.offerLetter.create({ data: { applicationId: id, ...parsed.data } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'OfferLetter', entityId: offer.id, summary: 'Created offer letter', after: offer });
    return ok({ offer }, 201);
  } catch (e) { return handleApiError(e); }
}
