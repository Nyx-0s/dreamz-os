import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export async function GET(){ try{ await requirePermission('hrms.*'); const items=await prisma.payrollItem.findMany({orderBy:{id:'desc'}, include:{employee:true,payrollRun:true,payments:true}, take:200}); return ok({payslips: items.map(i=>({id:i.id, employee:i.employee, periodStart:i.payrollRun.periodStart, periodEnd:i.payrollRun.periodEnd, grossAmount:i.grossAmount, deductions:i.deductions, netAmount:i.netAmount, status:i.status, payments:i.payments, payslipNo:`PS-${i.id.slice(0,8).toUpperCase()}`}))}); }catch(e){return handleApiError(e);} }
