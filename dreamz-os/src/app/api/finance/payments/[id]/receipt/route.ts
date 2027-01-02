import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('finance.*');
    const rl = await checkRateLimit({ key: rateLimitKey(req, `receipt:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const payment = await prisma.payment.findUnique({ where: { id: id }, include: { allocations: { include: { charge: true } } } });
    if (!payment) return bad('Payment not found', 404);
    const receipt = { receiptNo: `RCP-${payment.id.slice(0,8).toUpperCase()}`, paymentId: payment.id, amount: payment.amount, currency: payment.currency, mode: payment.mode, status: payment.status, reference: payment.reference, receivedAt: payment.receivedAt, allocations: payment.allocations };
    const url = new URL(req.url);
    if (url.searchParams.get('download') === '1') {
      await auditLog({ actorId: user.id, action: 'DOWNLOAD_RECEIPT', entityType: 'Payment', entityId: payment.id, summary: `Receipt downloaded ${receipt.receiptNo}` });
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${receipt.receiptNo}</title>
      <style>body{font-family:Arial,sans-serif;margin:40px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;margin-top:16px}td,th{border:1px solid #ddd;padding:8px;text-align:left}.muted{color:#555;font-size:12px}</style></head>
      <body><h1>Dreamz Receipt ${receipt.receiptNo}</h1>
      <p class="muted">Payment ID: ${payment.id}</p>
      <table><tr><th>Amount</th><td>${receipt.currency} ${Number(receipt.amount).toLocaleString('en-IN')}</td></tr>
      <tr><th>Status</th><td>${receipt.status}</td></tr>
      <tr><th>Mode</th><td>${receipt.mode}</td></tr>
      <tr><th>Reference</th><td>${receipt.reference || '-'}</td></tr>
      <tr><th>Received at</th><td>${receipt.receivedAt ? new Date(receipt.receivedAt).toLocaleString() : '-'}</td></tr></table>
      <h2 style="font-size:16px;margin-top:20px">Allocations</h2>
      <table><thead><tr><th>Charge</th><th>Amount</th></tr></thead><tbody>${payment.allocations.map(a=>`<tr><td>${a.charge?.description || a.chargeId}</td><td>${Number(a.amount).toLocaleString('en-IN')}</td></tr>`).join('') || '<tr><td colspan="2">No allocations</td></tr>'}</tbody></table>
      <p class="muted" style="margin-top:24px">Generated from Dreamz OS. Internal document.</p></body></html>`;
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="receipt-${receipt.receiptNo}.html"` } });
    }
    return ok({ receipt });
  } catch (e) { return handleApiError(e); }
}
