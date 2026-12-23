import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const componentSchema = z.object({ name: z.string().min(1), type: z.enum(['EARNING','DEDUCTION']), amount: z.coerce.number() });
const schema = z.object({
  employeeId: z.string().min(1),
  basicSalary: z.coerce.number().nonnegative().optional(),
  components: z.array(componentSchema).optional(),
  grossAmount: z.coerce.number().optional(),
  deductions: z.coerce.number().optional(),
  netAmount: z.coerce.number().optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('hrms.*');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can add payroll items', 403);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    let grossAmount = d.grossAmount;
    let deductions = d.deductions ?? 0;
    let netAmount = d.netAmount;
    let breakdown: any = null;

    if (d.basicSalary !== undefined || (d.components && d.components.length > 0)) {
      const basic = d.basicSalary ?? 0;
      const components = d.components ?? [];
      const earnings = components.filter(c=>c.type==='EARNING').reduce((s,c)=>s+c.amount,0);
      deductions = components.filter(c=>c.type==='DEDUCTION').reduce((s,c)=>s+c.amount,0);
      grossAmount = basic + earnings;
      netAmount = grossAmount - deductions;
      breakdown = { basicSalary: basic, components, earnings, deductions, grossAmount, netAmount, statutoryDeductionsConfigured: false };
      if (netAmount < 0) return bad('Net amount cannot be negative');
    }

    if (grossAmount === undefined || netAmount === undefined) return bad('Provide grossAmount/netAmount or basicSalary/components');
    const item = await prisma.payrollItem.create({ data: { payrollRunId: id, employeeId: d.employeeId, grossAmount: grossAmount as any, deductions: (deductions || 0) as any, netAmount: netAmount as any } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'PayrollItem', entityId: item.id, summary: 'Added payroll item', after: { ...d, grossAmount, deductions, netAmount, breakdown } });
    return ok({ item, breakdown }, 201);
  } catch (e) { return handleApiError(e); }
}
