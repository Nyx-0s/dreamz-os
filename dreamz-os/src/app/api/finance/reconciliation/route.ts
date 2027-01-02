import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isFinanceApprover } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({ periodStart: z.string().min(1), periodEnd: z.string().min(1), mode: z.string().optional(), notes: z.string().optional() });

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const rl = await checkRateLimit({ key: rateLimitKey(req, `finance-recon:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const { searchParams } = new URL(req.url);
    const from = searchParams.get('from');
    const to = searchParams.get('to');
    const where: any = {};
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) { const d = new Date(to); d.setDate(d.getDate()+1); where.createdAt.lt = d; }
    }
    const payments = await prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, take: 500 });
    const byMode: Record<string, { count: number; received: number; pending: number; refunded: number; failed: number }> = {};
    for (const p of payments) {
      const m = p.mode || 'UNKNOWN';
      byMode[m] = byMode[m] || { count:0, received:0, pending:0, refunded:0, failed:0 };
      byMode[m].count += 1;
      const amt = Number(p.amount);
      if (p.status === 'RECEIVED') byMode[m].received += amt;
      else if (p.status === 'PENDING') byMode[m].pending += amt;
      else if (p.status === 'REFUNDED') byMode[m].refunded += amt;
      else if (p.status === 'FAILED') byMode[m].failed += amt;
    }
    const totals = {
      received: payments.filter(p=>p.status==='RECEIVED').reduce((s,p)=>s+Number(p.amount),0),
      pending: payments.filter(p=>p.status==='PENDING').reduce((s,p)=>s+Number(p.amount),0),
      refunded: payments.filter(p=>p.status==='REFUNDED').reduce((s,p)=>s+Number(p.amount),0),
      failed: payments.filter(p=>p.status==='FAILED').reduce((s,p)=>s+Number(p.amount),0),
      count: payments.length,
    };
    return ok({ totals, byMode, payments: payments.slice(0,100) });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    if (!isFinanceApprover(user)) return bad('Only MD/CEO approvers can record reconciliation', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `finance-recon-write:${user.id}`), limit: 10, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    // Record reconciliation as an audited action (no fake external bank sync).
    const summary = `Reconciliation recorded ${d.periodStart} to ${d.periodEnd}${d.mode ? ' mode='+d.mode : ''}`;
    await auditLog({ actorId: user.id, action: 'FINANCE_RECONCILIATION', entityType: 'FinanceReconciliation', entityId: d.periodStart+'_'+d.periodEnd, summary, after: d });
    return ok({ ok: true, summary }, 201);
  } catch (e) { return handleApiError(e); }
}
