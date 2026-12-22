import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isFinanceApprover } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({ personId: z.string().optional(), amount: z.coerce.number().positive(), mode: z.enum(['CASH','BANK','ONLINE','CHEQUE','OTHER']), reference: z.string().optional(), notes: z.string().optional(), status: z.enum(['PENDING','RECEIVED','FAILED','REFUNDED']).optional(), chargeId: z.string().optional() });

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const rl = await checkRateLimit({ key: rateLimitKey(req, `finance-payments:${user.id}`), limit: 60, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const payments = await prisma.payment.findMany({ orderBy: { createdAt: 'desc' }, include: { allocations: { include: { charge: true } } }, take: 200 });
    return ok({ payments });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const status = d.status || 'PENDING'; // do not represent unverified as successful by default
    // Owner policy: all finances need MD or CEO approval. Staff/Finance Managers record requests (PENDING);
    // only MD / CEO (or the owner's Super Admin break-glass role) can record a finalized status directly.
    if (['RECEIVED','REFUNDED','FAILED'].includes(status) && !isFinanceApprover(user)) {
      return bad('Only MD/CEO approvers can record finalized payment status', 403);
    }
    const rl = await checkRateLimit({ key: rateLimitKey(req, `finance-payments-write:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({ data: { personId: d.personId || null, amount: d.amount as any, mode: d.mode, status, reference: d.reference, notes: d.notes } });
      if (d.chargeId) {
        await tx.paymentAllocation.create({ data: { paymentId: p.id, chargeId: d.chargeId, amount: d.amount as any } });
        const charge = await tx.charge.findUnique({ where: { id: d.chargeId }, include: { allocations: true } });
        if (charge) {
          const paid = charge.allocations.filter(a => a.paymentId !== p.id || status === 'RECEIVED').reduce((s, a) => s + Number(a.amount), 0);
          // only count allocations whose payments are RECEIVED
          const receivedAllocs = await tx.paymentAllocation.findMany({ where: { chargeId: d.chargeId }, include: { payment: true } });
          const receivedPaid = receivedAllocs.filter(a => a.payment.status === 'RECEIVED').reduce((s,a)=>s+Number(a.amount),0);
          const total = Number(charge.amount);
          await tx.charge.update({ where: { id: d.chargeId }, data: { status: receivedPaid >= total ? 'PAID' : receivedPaid > 0 ? 'PARTIAL' : 'PENDING' } });
        }
      }
      return p;
    });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Payment', entityId: payment.id, summary: `Recorded payment ${payment.amount} ${payment.mode} (${payment.status})`, after: { ...d, status } });
    return ok({ payment }, 201);
  } catch (e) { return handleApiError(e); }
}
