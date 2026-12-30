import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess, assertCrmRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const updateSchema = z.object({
  status: z.enum(['NEW','CONTACTED','QUALIFIED','CONVERTED','LOST','ARCHIVED']).optional(),
  ownerId: z.string().nullable().optional(),
  interestedService: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  score: z.number().int().min(0).max(100).nullable().optional(),
  nextFollowUpAt: z.string().nullable().optional(),
  vertical: z.string().optional(),
  targetLanguage: z.string().nullable().optional(),
  languageLevel: z.string().nullable().optional(),
  feeReceivedAmount: z.coerce.number().nonnegative().nullable().optional(),
});

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const lead = await prisma.lead.findUnique({ where: { id: id }, include: { person: true, owner: true, source: true, campaign: true, interactions: { orderBy: { occurredAt: 'desc' }, take: 50 }, aiCalls: { orderBy: { createdAt: 'desc' }, take: 5 }, tasks: { orderBy: { createdAt: 'desc' } }, cases: { include: { currentStage: true, pipeline: true } } } });
    if (!lead || lead.deletedAt) return bad('Lead not found', 404);
    await assertCrmRecordAccess(user, lead.ownerId);
    return ok({ lead });
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.lead.findUnique({ where: { id: id } });
    if (!before) return bad('Lead not found', 404);
    await assertCrmRecordAccess(user, before.ownerId);
    const data: any = { ...parsed.data };
    // only managers can reassign ownership
    if (data.ownerId !== undefined && data.ownerId !== before.ownerId) {
      const { isManagerRole } = await import('@/lib/rbac');
      if (!isManagerRole(user)) return bad('Only managers can reassign leads', 403);
    }
    if (data.nextFollowUpAt) data.nextFollowUpAt = new Date(data.nextFollowUpAt);
    if (data.nextFollowUpAt === null) data.nextFollowUpAt = null;
    if (data.status === 'CONVERTED' && !before.convertedAt) data.convertedAt = new Date();
    const lead = await prisma.lead.update({ where: { id: id }, data, include: { person: true, owner: true, source: true } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'Lead', entityId: id, summary: `Updated lead ${lead.id}`, before, after: data });
    return ok({ lead });
  } catch (e) { return handleApiError(e); }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('crm.*');
    const before = await prisma.lead.findUnique({ where: { id: id } });
    if (!before) return bad('Lead not found', 404);
    await assertCrmRecordAccess(user, before.ownerId);
    await prisma.lead.update({ where: { id: id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
    await auditLog({ actorId: user.id, action: 'ARCHIVE', entityType: 'Lead', entityId: id, summary: `Archived lead ${id}`, before });
    return ok({ success: true });
  } catch (e) { return handleApiError(e); }
}
