import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission, isManagerRole } from '@/lib/rbac';
import { LEAVE_POLICY, getPaidLeaveSummary, policyBlurb } from '@/lib/leave-policy';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(req.url);
    const requestedEmployeeId = searchParams.get('employeeId') || undefined;

    let employee = null as any;
    if (requestedEmployeeId) {
      // Cross-employee self-service view: HR admins see all, Team Leaders only their team/department.
      const { canManageEmployee } = await import('@/lib/rbac');
      if (!(await canManageEmployee(user, requestedEmployeeId, { allowSelf: true }))) return bad('Forbidden', 403);
      employee = await prisma.employee.findUnique({ where: { id: requestedEmployeeId }, include: { manager: true, user: { select: { id: true } } } });
    } else {
      employee = await prisma.employee.findFirst({ where: { userId: user.id }, include: { manager: true, user: { select: { id: true } } } });
    }
    if (!employee) return ok({ employee: null, message: 'No employee profile is linked to this account.' });

    // Final ownership guard: never return another person's records unless the scope check above allowed it.
    if (employee.userId !== user.id) {
      const { canManageEmployee } = await import('@/lib/rbac');
      if (!(await canManageEmployee(user, employee.id, { allowSelf: true }))) return bad('Forbidden', 403);
    }
    delete (employee as any).user;

    const year = new Date().getFullYear();
    const [attendance, leaves, payslips, docs, policies, approvedLeaves] = await Promise.all([
      prisma.attendanceRecord.findMany({ where: { employeeId: employee.id }, orderBy: { date: 'desc' }, take: 50 }),
      prisma.leaveRequest.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.payrollItem.findMany({ where: { employeeId: employee.id }, include: { payrollRun: true, payments: true }, orderBy: { id: 'desc' }, take: 50 }),
      prisma.employeeDocument.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.policy.findMany({ where: { isActive: true }, orderBy: { createdAt: 'desc' }, include: { acknowledgements: { where: { employeeId: employee.id } } } }),
      prisma.leaveRequest.findMany({ where: { employeeId: employee.id, status: 'APPROVED', startDate: { gte: new Date(`${year}-01-01`), lt: new Date(`${year+1}-01-01`) } } }),
    ]);

    const summary = await getPaidLeaveSummary(employee.id, year);
    const balances = [{ leaveType: LEAVE_POLICY.label, code: LEAVE_POLICY.leaveType, year, allowance: summary.allowance, accruedThisYear: summary.accruedThisYear, carryForward: summary.carryForward, usedDays: summary.usedDays, remaining: summary.remaining }];
    const leavePolicy = { ...summary.policy, blurb: policyBlurb() };

    return ok({
      employee: { id: employee.id, name: `${employee.firstName} ${employee.lastName || ''}`.trim(), email: employee.email, department: employee.department, designation: employee.designation, status: employee.status, manager: employee.manager ? { id: employee.manager.id, name: `${employee.manager.firstName} ${employee.manager.lastName || ''}`.trim() } : null },
      balances,
      leavePolicy,
      leaveSummary: summary,
      attendance,
      leaves,
      payslips: payslips.map(i => ({ id: i.id, payslipNo: `PS-${i.id.slice(0,8).toUpperCase()}`, periodStart: i.payrollRun.periodStart, periodEnd: i.payrollRun.periodEnd, grossAmount: i.grossAmount, deductions: i.deductions, netAmount: i.netAmount, status: i.status, payments: i.payments })),
      documents: docs.map((d:any)=>({ id:d.id, type:d.type, title:d.title, fileName:d.fileName, createdAt:d.createdAt, sensitivity:d.sensitivity })),
      policies: policies.map(p => ({ id: p.id, title: p.title, version: p.version, acknowledged: p.acknowledgements.length > 0, acknowledgedAt: p.acknowledgements[0]?.acknowledgedAt || null })),
    });
  } catch (e) { return handleApiError(e); }
}
