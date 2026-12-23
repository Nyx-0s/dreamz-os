import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isFinanceApprover } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.enum(['PENDING','RECEIVED','FAILED','REFUNDED']), reference: z.string().optional(), notes: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('finance.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.payment.findUnique({ where: { id: id }, include: { allocations: true } });
    if (!before) return bad('Payment not found', 404);
    // Owner policy: finalized/refund status changes need MD or CEO approval (Finance Manager only requests).
    if (['REFUNDED','RECEIVED','FAILED'].includes(parsed.data.status) && parsed.data.status !== before.status) {
      if (!isFinanceApprover(user)) return bad('Only MD/CEO approvers can approve or finalize payment status changes', 403);
    }
    const payment = await prisma.$transaction(async (tx) => {
      const pmt = await tx.payment.update({ where: { id: id }, data: { status: parsed.data.status, reference: parsed.data.reference ?? before.reference, notes: parsed.data.notes ?? before.notes } });
      // recalc charge statuses for linked allocations based on RECEIVED payments only
      if (['RECEIVED','FAILED','REFUNDED','PENDING'].includes(parsed.data.status)) {
        for (const alloc of before.allocations) {
          const receivedAllocs = await tx.paymentAllocation.findMany({ where: { chargeId: alloc.chargeId }, include: { payment: true } });
          const receivedPaid = receivedAllocs.filter(a => a.payment.status === 'RECEIVED').reduce((s,a)=>s+Number(a.amount),0);
          const charge = await tx.charge.findUnique({ where: { id: alloc.chargeId } });
          if (charge) {
            const total = Number(charge.amount);
            await tx.charge.update({ where: { id: charge.id }, data: { status: receivedPaid >= total ? 'PAID' : receivedPaid > 0 ? 'PARTIAL' : 'PENDING' } });
          }
        }
      }
      return pmt;
    });
    await auditLog({ actorId: user.id, action: 'UPDATE_PAYMENT_STATUS', entityType: 'Payment', entityId: payment.id, summary: `Payment status ${before.status} -> ${payment.status}`, before, after: parsed.data });
    return ok({ payment });
  } catch (e) { return handleApiError(e); }
}
