import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(){
  try{
    const user = await requirePermission('hrms.*');
    const { scopedEmployeeIds } = await import('@/lib/rbac');
    const ids = await scopedEmployeeIds(user);
    if (ids !== null && ids.length === 0) return ok({ payslips: [] });
    const where: any = ids === null ? {} : { employeeId: { in: ids } };
    const items = await prisma.payrollItem.findMany({ where, orderBy:{id:'desc'}, include:{employee:{ select:{ id:true, firstName:true, lastName:true, department:true, designation:true, userId:true } }, payrollRun:true, payments:true}, take:200 });
    return ok({payslips: items.map(i=>({id:i.id, employee:i.employee, periodStart:i.payrollRun.periodStart, periodEnd:i.payrollRun.periodEnd, grossAmount:i.grossAmount, deductions:i.deductions, netAmount:i.netAmount, status:i.status, payments:i.payments, payslipNo:`PS-${i.id.slice(0,8).toUpperCase()}`}))});
  } catch(e){ return handleApiError(e); }
}
