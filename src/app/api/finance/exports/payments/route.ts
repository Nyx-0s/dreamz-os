import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

function csvEscape(v: any) { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s; }

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status') || undefined;
    const where: any = {}; if (status) where.status = status;
    const payments = await prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, include: { allocations: { include: { charge: true } } }, take: 5000 });
    const header = ['paymentId','receivedAt','amount','currency','mode','status','reference','notes','allocations'];
    const rows = payments.map(p => [p.id, p.receivedAt?.toISOString()||'', String(p.amount), p.currency, p.mode, p.status, p.reference||'', p.notes||'', p.allocations.map(a=> (a.charge?.description||a.chargeId)+':'+String(a.amount)).join('|')]);
    const csv = [header.join(','), ...rows.map(r=>r.map(csvEscape).join(','))].join('\n');
    await auditLog({ actorId: user.id, action: 'EXPORT_PAYMENTS', entityType: 'Payment', summary: `Exported ${payments.length} payments CSV` });
    return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="payments-export.csv"' } });
  } catch (e) { return handleApiError(e); }
}
