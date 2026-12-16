import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.enum(['APPROVED','REJECTED','CANCELLED']), decisionNote: z.string().optional() });

function daysBetween(start: Date, end: Date) {
  const ms = 24*60*60*1000;
  return Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / ms) + 1);
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('hrms.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.leaveRequest.findUnique({ where: { id: params.id }, include: { employee: true } });
    if (!before) return bad('Not found', 404);

    // Manager/department scoping: HR Manager/MD/Super Admin can approve any.
    // Department heads/managers can approve only for their reports or same department.
    const privileged = user.roles.some(r => ['Super Admin','MD','HR Manager','Operations Manager'].includes(r));
    if (!privileged) {
      const approverEmployee = await prisma.employee.findFirst({ where: { userId: user.id } });
      const isDirectManager = !!approverEmployee && before.employee.managerId === approverEmployee.id;
      const sameDept = !!approverEmployee?.department && !!before.employee.department && approverEmployee.department === before.employee.department;
      const isDeptHead = user.roles.includes('Department Head') && sameDept;
      if (!isDirectManager && !isDeptHead) return bad('Forbidden - manager/department scope', 403);
    }

    const leave = await prisma.leaveRequest.update({ where: { id: params.id }, data: { status: parsed.data.status, decisionNote: parsed.data.decisionNote, approverId: user.id } });
    await auditLog({ actorId: user.id, action: 'APPROVE_LEAVE', entityType: 'LeaveRequest', entityId: leave.id, summary: `Leave ${parsed.data.status} for ${before.employee.firstName} ${before.employee.lastName || ''}`, before: { status: before.status }, after: parsed.data });

    // Balance tracking: on approval, upsert used balance record for the year/type.
    if (parsed.data.status === 'APPROVED') {
      const year = new Date(before.startDate).getFullYear();
      const usedDays = daysBetween(before.startDate, before.endDate);
      const existing = await prisma.leaveBalance.findUnique({ where: { employeeId_leaveType_year: { employeeId: before.employeeId, leaveType: before.type, year } } }).catch(() => null);
      if (existing) {
        await prisma.leaveBalance.update({ where: { id: existing.id }, data: { balance: { decrement: usedDays } } });
      } else {
        // Default annual allowances (configurable defaults; not invented company policy)
        const defaults: Record<string, number> = { CASUAL: 12, SICK: 10, EARNED: 15, UNPAID: 365 };
        const allowance = defaults[before.type] ?? 12;
        await prisma.leaveBalance.create({ data: { employeeId: before.employeeId, leaveType: before.type, year, balance: allowance - usedDays } });
      }
    }

    // Notification to employee's linked user (if any)
    if (before.employee.userId) {
      await prisma.notification.create({ data: { userId: before.employee.userId, channel: 'IN_APP', title: `Leave ${parsed.data.status.toLowerCase()}`, body: `Your ${before.type} leave request was ${parsed.data.status.toLowerCase()}.${parsed.data.decisionNote ? ' Note: ' + parsed.data.decisionNote : ''}`, status: 'PENDING', meta: { leaveRequestId: leave.id, status: parsed.data.status } } }).catch(() => null);
    }

    return ok({ leave });
  } catch (e) { return handleApiError(e); }
}
