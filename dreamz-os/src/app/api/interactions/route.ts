import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess, assertLeadAccess, accessibleSheetIds, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  leadId: z.string().optional(),
  caseId: z.string().optional(),
  personId: z.string().optional(),
  type: z.string().min(1),
  direction: z.string().optional(),
  subject: z.string().optional(),
  content: z.string().optional(),
  occurredAt: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { searchParams } = new URL(req.url);
    const leadId = searchParams.get('leadId') || undefined;
    const caseId = searchParams.get('caseId') || undefined;
    // Staff also see interactions on leads from sheets they were personally granted.
    const sheetIds = isManagerRole(user) ? [] : await accessibleSheetIds(user);
    const scope = isManagerRole(user) ? {} : { OR: [{ userId: user.id }, { lead: { ownerId: user.id } }, { case: { ownerId: user.id } }, ...(sheetIds.length ? [{ lead: { sheetId: { in: sheetIds } } }] : [])] };
    const interactions = await prisma.interaction.findMany({ where: { ...scope, ...(leadId ? { leadId } : {}), ...(caseId ? { caseId } : {}) }, include: { user: true }, orderBy: { occurredAt: 'desc' }, take: 200 });
    return ok({ interactions });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    if (d.leadId) { const lead = await prisma.lead.findUnique({ where: { id: d.leadId } }); if (!lead) return bad('Lead not found', 404); await assertLeadAccess(user, lead); }
    if (d.caseId) { const c = await prisma.caseRecord.findUnique({ where: { id: d.caseId } }); if (!c) return bad('Case not found', 404); assertRecordAccess(user, c.ownerId); }
    const interaction = await prisma.interaction.create({ data: { ...d, userId: user.id, occurredAt: d.occurredAt ? new Date(d.occurredAt) : new Date() } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Interaction', entityId: interaction.id, summary: `Logged ${d.type} interaction`, after: interaction });
    return ok({ interaction }, 201);
  } catch (e) { return handleApiError(e); }
}
