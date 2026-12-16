import { NextRequest } from 'next/server';
import { z } from 'zod';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';

const componentSchema = z.object({ name: z.string().min(1), type: z.enum(['EARNING','DEDUCTION']), amount: z.coerce.number() });
const schema = z.object({
  basicSalary: z.coerce.number().nonnegative(),
  components: z.array(componentSchema).default([]),
  // Configurable: no statutory deductions currently configured (owner-approved). Structure supports future statutory components.
  statutoryDeductionsEnabled: z.boolean().optional().default(false),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can preview payroll', 403);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { basicSalary, components, statutoryDeductionsEnabled } = parsed.data;
    const earnings = components.filter(c=>c.type==='EARNING').reduce((s,c)=>s+c.amount,0);
    const deductions = components.filter(c=>c.type==='DEDUCTION').reduce((s,c)=>s+c.amount,0);
    const grossAmount = basicSalary + earnings;
    const netAmount = grossAmount - deductions;
    if (netAmount < 0) return bad('Net amount cannot be negative');
    return ok({
      preview: {
        basicSalary,
        components,
        earnings,
        deductions,
        grossAmount,
        netAmount,
        statutoryDeductionsEnabled: !!statutoryDeductionsEnabled,
        statutoryNote: statutoryDeductionsEnabled ? 'Statutory deductions are marked enabled but no statutory rates are configured. Configure rates before processing.' : 'No statutory deductions configured (owner-approved).',
      }
    });
  } catch (e) { return handleApiError(e); }
}
