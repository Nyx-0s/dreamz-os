import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';

export async function GET(){
  try{
    const user = await requirePermission('hrms.*');
    const where: any = {};
    if (!isManagerRole(user)) {
      const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
      if (!selfEmp) return ok({ payslips: [] });
      where.employeeId = selfEmp.id;
    }
    const items = await prisma.payrollItem.findMany({ where, orderBy:{id:'desc'}, include:{employee:{ select:{ id:true, firstName:true, lastName:true, department:true, designation:true, userId:true } }, payrollRun:true, payments:true}, take:200 });
    return ok({payslips: items.map(i=>({id:i.id, employee:i.employee, periodStart:i.payrollRun.periodStart, periodEnd:i.payrollRun.periodEnd, grossAmount:i.grossAmount, deductions:i.deductions, netAmount:i.netAmount, status:i.status, payments:i.payments, payslipNo:`PS-${i.id.slice(0,8).toUpperCase()}`}))});
  } catch(e){ return handleApiError(e); }
}
