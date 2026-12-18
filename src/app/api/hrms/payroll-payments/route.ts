import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isFinanceApprover } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ payrollItemId: z.string().min(1), amount: z.coerce.number().positive(), mode: z.enum(['CASH','BANK','ONLINE','CHEQUE','OTHER']), reference: z.string().optional(), notes: z.string().optional() });
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    // Owner policy: salary disbursement is a financial movement — needs MD/CEO approval.
    if (!isFinanceApprover(user)) return bad('Payroll payments need MD/CEO approval', 403);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const payment = await prisma.$transaction(async (tx) => {
      const pmt = await tx.payrollPayment.create({ data: { payrollItemId: d.payrollItemId, amount: d.amount as any, mode: d.mode, reference: d.reference, notes: d.notes } });
      await tx.payrollItem.update({ where: { id: d.payrollItemId }, data: { status: 'PAID' } });
      return pmt;
    });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'PayrollPayment', entityId: payment.id, summary: `Payroll payment ${d.mode} ${d.amount}`, after: d });
    return ok({ payment }, 201);
  } catch (e) { return handleApiError(e); }
}
