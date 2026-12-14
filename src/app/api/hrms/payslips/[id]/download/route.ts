import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requireUser();
    const item = await prisma.payrollItem.findUnique({ where: { id: params.id }, include: { employee: true, payrollRun: true, payments: true } });
    if (!item) return bad('Payslip not found', 404);
    const isHr = hasPermission(user, 'hrms.*');
    if (!isHr) {
      const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
      if (!selfEmp || selfEmp.id !== item.employeeId) return bad('Forbidden', 403);
    }
    const payslipNo = `PS-${item.id.slice(0,8).toUpperCase()}`;
    await auditLog({ actorId: user.id, action: 'DOWNLOAD_PAYSLIP', entityType: 'PayrollItem', entityId: item.id, summary: `Downloaded payslip ${payslipNo}` });
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Payslip ${payslipNo}</title>
    <style>body{font-family:Arial,sans-serif;margin:40px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;margin-top:16px}td,th{border:1px solid #ddd;padding:8px;text-align:left}.muted{color:#555;font-size:12px}</style></head>
    <body><h1>Dreamz Payslip ${payslipNo}</h1>
    <p class="muted">Employee: ${item.employee.firstName} ${item.employee.lastName || ''} (${item.employee.department || 'No dept'})</p>
    <p class="muted">Period: ${new Date(item.payrollRun.periodStart).toLocaleDateString()} - ${new Date(item.payrollRun.periodEnd).toLocaleDateString()}</p>
    <table><tr><th>Gross</th><td>INR ${Number(item.grossAmount).toLocaleString('en-IN')}</td></tr>
    <tr><th>Deductions</th><td>INR ${Number(item.deductions).toLocaleString('en-IN')}</td></tr>
    <tr><th>Net</th><td>INR ${Number(item.netAmount).toLocaleString('en-IN')}</td></tr>
    <tr><th>Status</th><td>${item.status}</td></tr></table>
    <h2 style="font-size:16px;margin-top:20px">Payments</h2>
    <table><thead><tr><th>Date</th><th>Mode</th><th>Amount</th><th>Reference</th></tr></thead><tbody>${item.payments.map(p=>`<tr><td>${new Date(p.paidAt).toLocaleDateString()}</td><td>${p.mode}</td><td>INR ${Number(p.amount).toLocaleString('en-IN')}</td><td>${p.reference||'-'}</td></tr>`).join('') || '<tr><td colspan="4">No payments recorded</td></tr>'}</tbody></table>
    <p class="muted" style="margin-top:24px">Generated from Dreamz OS. Internal confidential document.</p></body></html>`;
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': `attachment; filename="payslip-${payslipNo}.html"` } });
  } catch (e) { return handleApiError(e); }
}
