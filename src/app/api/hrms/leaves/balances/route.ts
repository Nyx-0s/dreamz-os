import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';

const DEFAULTS: Record<string, number> = { CASUAL: 12, SICK: 10, EARNED: 15, UNPAID: 365 };
function daysBetween(start: Date, end: Date) {
  const ms = 24*60*60*1000;
  return Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / ms) + 1);
}

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { searchParams } = new URL(req.url);
    let employeeId = searchParams.get('employeeId') || undefined;
    const year = Number(searchParams.get('year') || new Date().getFullYear());
    if (!employeeId) return bad('employeeId is required');
    if (!isManagerRole(user)) {
      const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
      if (!selfEmp || selfEmp.id !== employeeId) return bad('Forbidden', 403);
    }

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return bad('Employee not found', 404);

    const approved = await prisma.leaveRequest.findMany({ where: { employeeId, status: 'APPROVED', startDate: { gte: new Date(`${year}-01-01`), lt: new Date(`${year+1}-01-01`) } } });
    const used: Record<string, number> = {};
    for (const l of approved) { used[l.type] = (used[l.type] || 0) + daysBetween(l.startDate, l.endDate); }

    // Ensure balance records exist (tracking)
    const types = Object.keys(DEFAULTS);
    const balances = [] as any[];
    for (const leaveType of types) {
      const allowance = DEFAULTS[leaveType];
      const usedDays = used[leaveType] || 0;
      const remaining = leaveType === 'UNPAID' ? null : Math.max(0, allowance - usedDays);
      const rec = await prisma.leaveBalance.upsert({
        where: { employeeId_leaveType_year: { employeeId, leaveType, year } },
        create: { employeeId, leaveType, year, balance: remaining ?? 365 },
        update: { balance: remaining ?? 365 },
      });
      balances.push({ leaveType, year, allowance, usedDays, remaining, recordId: rec.id });
    }
    return ok({ employee: { id: employee.id, name: `${employee.firstName} ${employee.lastName || ''}`.trim(), department: employee.department }, year, balances });
  } catch (e) { return handleApiError(e); }
}
