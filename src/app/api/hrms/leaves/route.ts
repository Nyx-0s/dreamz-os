import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, requireUser, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { LEAVE_POLICY, leaveDays, getPaidLeaveSummary, policyBlurb } from '@/lib/leave-policy';

const schema = z.object({ employeeId: z.string().min(1), type: z.string().optional(), startDate: z.string().min(1), endDate: z.string().min(1), reason: z.string().optional() });
export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get('employeeId') || undefined;
    const status = searchParams.get('status') || undefined;
    const where: any = {};
    if (employeeId) where.employeeId = employeeId;
    if (status) where.status = status;
    // Scope: HR admins see all; Team Leaders see their team/department; everyone else only their own linked employee record.
    const { scopedEmployeeIds } = await import('@/lib/rbac');
    const ids = await scopedEmployeeIds(user);
    if (ids !== null) {
      if (ids.length === 0) return ok({ leaves: [] });
      if (employeeId && !ids.includes(employeeId)) return bad('Forbidden', 403);
      where.employeeId = employeeId || { in: ids };
    }
    const leaves = await prisma.leaveRequest.findMany({ where, orderBy: { createdAt: 'desc' }, include: { employee: { select: { id:true, firstName:true, lastName:true, department:true, designation:true, userId:true, managerId:true } } }, take: 200 });
    return ok({ leaves });
  } catch (e) { return handleApiError(e); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    // Self-service: any user may request leave for their own linked employee record.
    // HR admins may file for anyone; Team Leaders only for their team/department.
    const { canManageEmployee } = await import('@/lib/rbac');
    if (!(await canManageEmployee(user, d.employeeId, { allowSelf: true }))) return bad('Forbidden', 403);
    const employee = await prisma.employee.findUnique({ where: { id: d.employeeId } });
    if (!employee) return bad('Employee not found', 404);

    // Owner-set policy: paid leave is the only kind of leave. Anything else is refused rather than silently accepted.
    if (d.type && d.type !== LEAVE_POLICY.leaveType) {
      return bad(`Only paid leave is available (${policyBlurb()})`, 400);
    }
    const start = new Date(d.startDate); const end = new Date(d.endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return bad('Invalid dates', 400);
    if (end < start) return bad('End date cannot be before the start date', 400);
    const requested = leaveDays(start, end);
    if (start.getFullYear() !== end.getFullYear()) return bad('A leave request must start and end in the same calendar year', 400);
    const overlap = await prisma.leaveRequest.findFirst({
      where: { employeeId: d.employeeId, status: { in: ['PENDING', 'APPROVED'] }, startDate: { lte: end }, endDate: { gte: start } },
      select: { id: true, status: true },
    });
    if (overlap) return bad(`These dates overlap an existing ${overlap.status.toLowerCase()} leave request`, 409);
    const year = start.getFullYear();
    const summary = await getPaidLeaveSummary(d.employeeId, year);
    // Pending requests already spoken for are counted so two requests cannot both consume the same balance.
    const pendingRows = await prisma.leaveRequest.findMany({ where: { employeeId: d.employeeId, status: 'PENDING', startDate: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lt: new Date(`${year + 1}-01-01T00:00:00.000Z`) } }, select: { startDate: true, endDate: true } });
    const pendingDays = pendingRows.reduce((sum, r) => sum + leaveDays(r.startDate, r.endDate), 0);
    const available = summary.remaining - pendingDays;
    if (requested > available) {
      return bad(`Not enough paid leave for ${year}: ${Math.max(0, available)} day(s) available (${summary.remaining} remaining, ${pendingDays} already requested, pending approval). Policy: ${policyBlurb()}`, 400);
    }
    const leave = await prisma.leaveRequest.create({ data: { employeeId: d.employeeId, type: LEAVE_POLICY.leaveType, startDate: start, endDate: end, reason: d.reason } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'LeaveRequest', entityId: leave.id, summary: `Paid leave request (${requested} day(s)) for ${employee.firstName} ${employee.lastName || ''}`, after: { ...d, type: LEAVE_POLICY.leaveType, requested } });
    return ok({ leave, balance: { ...summary, pendingDays, availableAfterRequest: available - requested } }, 201);
  } catch (e) { return handleApiError(e); }
}
