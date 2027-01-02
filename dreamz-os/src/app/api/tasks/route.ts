import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess, assertLeadAccess, isManagerRole, isTeamLeader, canAssignWork, getSelfEmployee } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  priority: z.string().optional(),
  dueAt: z.string().optional(),
  leadId: z.string().optional(),
  caseId: z.string().optional(),
  assigneeId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { searchParams } = new URL(req.url);
    const leadId = searchParams.get('leadId') || undefined;
    const caseId = searchParams.get('caseId') || undefined;
    const status = searchParams.get('status') || undefined;
    // Asking for one lead's tasks requires access to that lead (sheet leads need a personal grant).
    if (leadId) {
      const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true, ownerId: true, sheetId: true } });
      if (!lead) return bad('Lead not found', 404);
      await assertLeadAccess(user, lead);
    }
    // Team Leaders see their own tasks plus everything assigned to / created by their team.
    let scope: any = isManagerRole(user) ? {} : { OR: [{ assigneeId: user.id }, { createdById: user.id }] };
    if (!isManagerRole(user) && isTeamLeader(user)) {
      const self = await getSelfEmployee(user);
      if (self) {
        const team = await prisma.employee.findMany({
          where: { deletedAt: null, userId: { not: null }, OR: [{ managerId: self.id }, ...(self.department ? [{ department: self.department }] : [])] },
          select: { userId: true },
        });
        const ids = Array.from(new Set([user.id, ...team.map((t) => t.userId).filter((x): x is string => !!x)]));
        scope = { OR: [{ assigneeId: { in: ids } }, { createdById: { in: ids } }] };
      }
    }
    const tasks = await prisma.task.findMany({ where: { ...scope, ...(leadId ? { leadId } : {}), ...(caseId ? { caseId } : {}), ...(status ? { status: status as any } : {}) }, include: { assignee: true, createdBy: true }, orderBy: { createdAt: 'desc' }, take: 200 });
    return ok({ tasks });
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
    // Assigning to someone else is a manager/team-leader action (MD, CEO, Super Admin, managers, Team Leaders).
    if (d.assigneeId) {
      if (d.assigneeId !== user.id && !canAssignWork(user)) return bad('Only managers and Team Leaders can assign a task to another person', 403);
      const assignee = await prisma.user.findFirst({ where: { id: d.assigneeId, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
      if (!assignee) return bad('Assignee not found or not active', 400);
    }
    const task = await prisma.task.create({ data: { title: d.title, description: d.description, priority: d.priority, dueAt: d.dueAt ? new Date(d.dueAt) : null, leadId: d.leadId || null, caseId: d.caseId || null, assigneeId: d.assigneeId || user.id, createdById: user.id } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Task', entityId: task.id, summary: `Created task ${task.title}`, after: task });
    return ok({ task }, 201);
  } catch (e) { return handleApiError(e); }
}
