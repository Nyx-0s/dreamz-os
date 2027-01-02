import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  caseId: z.string().optional(),
  personId: z.string().optional(),
  title: z.string().min(1),
  type: z.string().optional(),
  startsAt: z.string().min(1),
  endsAt: z.string().optional(),
  location: z.string().optional(),
  notes: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { searchParams } = new URL(req.url);
    const caseId = searchParams.get('caseId') || undefined;
    const where: any = { ...(caseId ? { caseId } : {}) };
    // Non-managers only see appointments linked to cases they own / unlinked ones they created context is unavailable; restrict to owned cases.
    const { isManagerRole } = await import('@/lib/rbac');
    if (!isManagerRole(user)) {
      // Appointment has no `person` relation (only personId), so resolve the people this user
      // owns leads for first, then match on the id.
      const myLeads = await prisma.lead.findMany({
        where: { ownerId: user.id },
        select: { personId: true },
        take: 500,
      });
      const personIds = Array.from(new Set(myLeads.map((l) => l.personId).filter((v): v is string => !!v)));
      where.OR = [{ case: { ownerId: user.id } }, { caseId: null, personId: { in: personIds } }];
    }
    if (caseId) {
      const c = await prisma.caseRecord.findUnique({ where: { id: caseId } });
      if (!c) return bad('Case not found', 404);
      assertRecordAccess(user, c.ownerId);
    }
    const appointments = await prisma.appointment.findMany({ where, orderBy: { startsAt: 'desc' }, take: 200 });
    return ok({ appointments });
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
    if (d.caseId) { const c = await prisma.caseRecord.findUnique({ where: { id: d.caseId } }); if (!c) return bad('Case not found', 404); assertRecordAccess(user, c.ownerId); }
    const appt = await prisma.appointment.create({ data: { caseId: d.caseId || null, personId: d.personId || null, title: d.title, type: d.type, startsAt: new Date(d.startsAt), endsAt: d.endsAt ? new Date(d.endsAt) : null, location: d.location, notes: d.notes } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Appointment', entityId: appt.id, summary: `Created appointment ${appt.title}`, after: d });
    return ok({ appointment: appt }, 201);
  } catch (e) { return handleApiError(e); }
}
