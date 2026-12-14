import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ amount: z.coerce.number().positive(), reason: z.string().optional(), mode: z.enum(['CASH','BANK','ONLINE','CHEQUE','OTHER']).optional() });

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('finance.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const original = await prisma.payment.findUnique({ where: { id: params.id } });
    if (!original) return bad('Payment not found', 404);
    if (original.status !== 'RECEIVED') return bad('Only RECEIVED payments can be refunded', 400);
    if (parsed.data.amount > Number(original.amount)) return bad('Refund exceeds original amount', 400);
    // Create refund REQUEST (PENDING). Finance manager approves via PATCH status=REFUNDED.
    const refund = await prisma.payment.create({ data: { personId: original.personId, amount: parsed.data.amount as any, mode: parsed.data.mode || original.mode, status: 'PENDING', reference: `REFUND_REQ:${original.id.slice(0,8)}`, notes: parsed.data.reason || `Refund request for payment ${original.id}` } });
    await auditLog({ actorId: user.id, action: 'REFUND_REQUEST', entityType: 'Payment', entityId: refund.id, summary: `Refund requested ${parsed.data.amount} for ${original.id}`, before: { originalPaymentId: original.id, amount: original.amount }, after: { refundId: refund.id, amount: refund.amount, status: refund.status } });
    return ok({ refund, message: 'Refund request created (PENDING approval)' }, 201);
  } catch (e) { return handleApiError(e); }
}
