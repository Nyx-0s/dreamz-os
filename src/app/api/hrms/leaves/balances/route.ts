import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
import { LEAVE_POLICY, getPaidLeaveSummary, syncPaidLeaveBalanceRow, policyBlurb } from '@/lib/leave-policy';

// Paid-leave balance under the owner-set policy: 1 paid leave per month (12/year), unused days carry
// forward up to 3 days, and there are no other leave types.
export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get('employeeId') || undefined;
    const year = Number(searchParams.get('year') || new Date().getFullYear());
    if (!employeeId) return bad('employeeId is required');
    if (!Number.isFinite(year) || year < 2000 || year > 2100) return bad('Invalid year');
    {
      const { canManageEmployee } = await import('@/lib/rbac');
      if (!(await canManageEmployee(user, employeeId, { allowSelf: true }))) return bad('Forbidden', 403);
    }

    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return bad('Employee not found', 404);

    const summary = await getPaidLeaveSummary(employeeId, year);
    const { rec } = await syncPaidLeaveBalanceRow(employeeId, year, summary);

    const balances = [{
      leaveType: LEAVE_POLICY.label,
      code: LEAVE_POLICY.leaveType,
      year,
      allowance: summary.allowance,
      accruedThisYear: summary.accruedThisYear,
      carryForward: summary.carryForward,
      usedDays: summary.usedDays,
      remaining: summary.remaining,
      recordId: rec.id,
    }];
    return ok({
      employee: { id: employee.id, name: `${employee.firstName} ${employee.lastName || ''}`.trim(), department: employee.department },
      year,
      policy: { ...summary.policy, blurb: policyBlurb() },
      summary,
      balances,
    });
  } catch (e) { return handleApiError(e); }
}
