import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { handleApiError, bad } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

function csvEscape(v: any) { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s; }

export async function GET(_req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const rl = await checkRateLimit({ key: rateLimitKey(_req, `finance-export:${user.id}`), limit: 10, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const charges = await prisma.charge.findMany({ orderBy: { createdAt: 'desc' }, include: { allocations: { include: { payment: true } } }, take: 5000 });
    const header = ['chargeId','description','amount','currency','status','dueDate','allocatedReceived','outstanding'];
    const rows = charges.map(c => {
      const alloc = c.allocations.filter(a=>a.payment.status==='RECEIVED').reduce((s,a)=>s+Number(a.amount),0);
      const out = Math.max(0, Number(c.amount)-alloc);
      return [c.id, c.description, String(c.amount), c.currency, c.status, c.dueDate?.toISOString()||'', String(alloc), String(out)];
    });
    const csv = [header.join(','), ...rows.map(r=>r.map(csvEscape).join(','))].join('\n');
    await auditLog({ actorId: user.id, action: 'EXPORT_CHARGES', entityType: 'Charge', summary: `Exported ${charges.length} charges CSV` });
    return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="charges-export.csv"' } });
  } catch (e) { return handleApiError(e); }
}
