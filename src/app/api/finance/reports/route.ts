import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export async function GET() {
  try {
    await requirePermission('finance.*');
    const [charges, payments] = await Promise.all([
      prisma.charge.findMany({ include: { allocations: { include: { payment: true } } } }),
      prisma.payment.findMany(),
    ]);
    const totalCharged = charges.reduce((s,c)=>s+Number(c.amount),0);
    const totalReceived = payments.filter(p=>p.status==='RECEIVED').reduce((s,p)=>s+Number(p.amount),0);
    const totalRefunded = payments.filter(p=>p.status==='REFUNDED').reduce((s,p)=>s+Number(p.amount),0);
    const totalPending = payments.filter(p=>p.status==='PENDING').reduce((s,p)=>s+Number(p.amount),0);
    const outstanding = charges.reduce((s,c)=>{ const paid=c.allocations.filter(a=>a.payment.status==='RECEIVED').reduce((a,x)=>a+Number(x.amount),0); return s + Math.max(0, Number(c.amount)-paid); },0);
    return ok({ report: { totalCharged, totalReceived, totalRefunded, totalPending, outstanding, netCollected: totalReceived-totalRefunded, chargeCount: charges.length, paymentCount: payments.length } });
  } catch (e) { return handleApiError(e); }
}
