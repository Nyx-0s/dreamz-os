import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission, isManagerRole } from '@/lib/rbac';

const DEFAULTS: Record<string, number> = { CASUAL: 12, SICK: 10, EARNED: 15, UNPAID: 365 };
function daysBetween(start: Date, end: Date) {
  const ms = 24*60*60*1000;
  return Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / ms) + 1);
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(req.url);
    const requestedEmployeeId = searchParams.get('employeeId') || undefined;

    let employee = null as any;
    if (requestedEmployeeId) {
      // Only HR/admin/manager can view another employee's self-service record.
      if (!hasPermission(user, 'hrms.*') && !isManagerRole(user)) return bad('Forbidden', 403);
      employee = await prisma.employee.findUnique({ where: { id: requestedEmployeeId }, include: { manager: true } });
    } else {
      employee = await prisma.employee.findFirst({ where: { userId: user.id }, include: { manager: true } });
    }
    if (!employee) return ok({ employee: null, message: 'No employee profile is linked to this account.' });

    // If not HR/admin, ensure the resolved employee belongs to the session user.
    if (!hasPermission(user, 'hrms.*') && !isManagerRole(user) && employee.userId !== user.id) return bad('Forbidden', 403);

    const year = new Date().getFullYear();
    const [attendance, leaves, payslips, docs, policies, approvedLeaves] = await Promise.all([
      prisma.attendanceRecord.findMany({ where: { employeeId: employee.id }, orderBy: { date: 'desc' }, take: 50 }),
      prisma.leaveRequest.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.payrollItem.findMany({ where: { employeeId: employee.id }, include: { payrollRun: true, payments: true }, orderBy: { id: 'desc' }, take: 50 }),
      prisma.employeeDocument.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.policy.findMany({ where: { isActive: true }, orderBy: { createdAt: 'desc' }, include: { acknowledgements: { where: { employeeId: employee.id } } } }),
      prisma.leaveRequest.findMany({ where: { employeeId: employee.id, status: 'APPROVED', startDate: { gte: new Date(`${year}-01-01`), lt: new Date(`${year+1}-01-01`) } } }),
    ]);

    const used: Record<string, number> = {};
    for (const l of approvedLeaves) { used[l.type] = (used[l.type] || 0) + daysBetween(l.startDate, l.endDate); }
    const balances = Object.keys(DEFAULTS).map((leaveType) => {
      const allowance = DEFAULTS[leaveType];
      const usedDays = used[leaveType] || 0;
      return { leaveType, year, allowance, usedDays, remaining: leaveType === 'UNPAID' ? null : Math.max(0, allowance - usedDays) };
    });

    return ok({
      employee: { id: employee.id, name: `${employee.firstName} ${employee.lastName || ''}`.trim(), email: employee.email, department: employee.department, designation: employee.designation, status: employee.status, manager: employee.manager ? { id: employee.manager.id, name: `${employee.manager.firstName} ${employee.manager.lastName || ''}`.trim() } : null },
      balances,
      attendance,
      leaves,
      payslips: payslips.map(i => ({ id: i.id, payslipNo: `PS-${i.id.slice(0,8).toUpperCase()}`, periodStart: i.payrollRun.periodStart, periodEnd: i.payrollRun.periodEnd, grossAmount: i.grossAmount, deductions: i.deductions, netAmount: i.netAmount, status: i.status, payments: i.payments })),
      documents: docs.map((d:any)=>({ id:d.id, type:d.type, title:d.title, fileName:d.fileName, createdAt:d.createdAt, sensitivity:d.sensitivity })),
      policies: policies.map(p => ({ id: p.id, title: p.title, version: p.version, acknowledged: p.acknowledgements.length > 0, acknowledgedAt: p.acknowledgements[0]?.acknowledgedAt || null })),
    });
  } catch (e) { return handleApiError(e); }
}
