'use client';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';

const APPROVER_ROLES = ['Super Admin', 'MD', 'CEO'];
const MODES = ['CASH', 'BANK', 'ONLINE', 'CHEQUE', 'OTHER'];

function StatusBadge({ status }: { status: string }) {
  const s = String(status || '').toUpperCase();
  const cls = s === 'RECEIVED' || s === 'PAID' ? 'badge-success' : s === 'REFUNDED' || s === 'FAILED' || s === 'CANCELLED' ? 'badge-danger' : s === 'PARTIAL' || s === 'PENDING' ? 'badge-warn' : 'badge-muted';
  return <span className={`badge ${cls}`}>{status}</span>;
}

export default function FinancePage() {
  const { data: session } = useSession();
  const roles: string[] = ((session?.user as any)?.roles || []) as string[];
  const canApprove = roles.some((r) => APPROVER_ROLES.includes(r));
  const [restricted, setRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [charges, setCharges] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [chargeForm, setChargeForm] = useState({ description: '', amount: '', dueDate: '' });
  const [payForm, setPayForm] = useState({ amount: '', mode: 'CASH', reference: '', notes: '', chargeId: '' });
  const [receipt, setReceipt] = useState<any>(null);
  const [recon, setRecon] = useState<any>(null);
  const [reconForm, setReconForm] = useState({ periodStart: '', periodEnd: '', mode: '', notes: '' });

  const load = useCallback(async () => {
    const safe = (r: Response) => (r.ok ? r.json() : Promise.reject(Object.assign(new Error('http'), { status: r.status }))).catch((e: any) => ({ __status: e?.status || 0 }));
    const [c, p, r, rec] = await Promise.all([
      fetch('/api/finance/charges').then(safe),
      fetch('/api/finance/payments').then(safe),
      fetch('/api/finance/reports').then(safe),
      fetch('/api/finance/reconciliation').then(safe),
    ]);
    const denied = [c, p, r].some((x: any) => x?.__status === 401 || x?.__status === 403);
    setRestricted(denied);
    setCharges(c.charges || []); setPayments(p.payments || []); setReport(r.report || null); setRecon(rec || {});
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function post(url: string, body: any, okMsg: string) {
    setErr(''); setMsg('');
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Failed'); return false; }
    setMsg(okMsg); await load(); return true;
  }
  async function patch(url: string, body: any, okMsg: string) {
    setErr(''); setMsg('');
    const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Failed'); return false; }
    setMsg(okMsg); await load(); return true;
  }

  if (restricted) {
    return (
      <div className="card p-6">
        <h1 className="text-xl font-bold">Finance is restricted</h1>
        <p className="text-sm text-slate-500 mt-2">Your role does not include finance access. Ask an administrator if you need it.</p>
      </div>
    );
  }

  const isRefundReq = (p: any) => p.status === 'PENDING' && String(p.reference || '').startsWith('REFUND_REQ:');

  return <div className="space-y-6">
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-bold">Finance &amp; Collections</h1>
        <p className="text-sm text-slate-500">Charges, payments, allocations, receipts, refunds and outstanding balances. Unverified payments stay PENDING until approved.</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        <a className="btn-secondary" href="/api/finance/exports/payments" target="_blank" rel="noreferrer">Export payments CSV</a>
        <a className="btn-secondary" href="/api/finance/exports/charges" target="_blank" rel="noreferrer">Export charges CSV</a>
      </div>
    </div>

    <div className={`rounded-xl border p-3 text-sm ${canApprove ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
      {canApprove
        ? 'Approver mode: you can verify payments, approve or reject refunds and record reconciliation.'
        : 'Request mode: you can create charges, record payments (PENDING) and raise refund requests. MD or CEO approval is required to verify payments, approve refunds and record reconciliation.'}
    </div>
    {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" role="alert">{err}</div>}
    {msg && <div className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-3">{msg}</div>}

    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 sm:gap-4">
      {[['Total charged', `₹${Number(report?.totalCharged || 0).toLocaleString('en-IN')}`], ['Received', `₹${Number(report?.totalReceived || 0).toLocaleString('en-IN')}`], ['Refunded', `₹${Number(report?.totalRefunded || 0).toLocaleString('en-IN')}`], ['Pending (unverified)', `₹${Number(report?.totalPending || 0).toLocaleString('en-IN')}`], ['Outstanding', `₹${Number(report?.outstanding || 0).toLocaleString('en-IN')}`]].map(([l, v]) => (
        <div key={String(l)} className="card p-4 sm:p-5 min-w-0"><div className="text-xs sm:text-sm text-slate-500">{l}</div><div className="text-lg sm:text-2xl font-bold mt-1.5 sm:mt-2 break-words">{v}</div></div>
      ))}
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Create charge / invoice</h2>
        <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); if (await post('/api/finance/charges', { ...chargeForm, amount: Number(chargeForm.amount) }, 'Charge created')) setChargeForm({ description: '', amount: '', dueDate: '' }); }}>
          <input className="input sm:col-span-2" placeholder="Description" aria-label="Charge description" value={chargeForm.description} onChange={(e) => setChargeForm({ ...chargeForm, description: e.target.value })} required />
          <input className="input" type="number" min="1" step="0.01" placeholder="Amount (INR)" aria-label="Amount" value={chargeForm.amount} onChange={(e) => setChargeForm({ ...chargeForm, amount: e.target.value })} required />
          <input className="input" type="date" aria-label="Due date" value={chargeForm.dueDate} onChange={(e) => setChargeForm({ ...chargeForm, dueDate: e.target.value })} />
          <button className="btn-primary sm:col-span-2">Create charge</button>
        </form>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Description</th><th className="text-right">Amount</th><th className="text-right">Allocated</th><th>Status</th></tr></thead><tbody>
          {charges.map((c: any) => { const alloc = (c.allocations || []).filter((a: any) => a.payment?.status === 'RECEIVED').reduce((s: number, a: any) => s + Number(a.amount), 0); return <tr key={c.id}><td className="min-w-[160px]">{c.description}</td><td className="text-right whitespace-nowrap">₹{Number(c.amount).toLocaleString('en-IN')}</td><td className="text-right whitespace-nowrap">₹{alloc.toLocaleString('en-IN')}</td><td><StatusBadge status={c.status} /></td></tr>; })}
          {!loading && charges.length === 0 && <tr><td colSpan={4} className="py-6 text-slate-500">No charges yet. Create the first one above.</td></tr>}
        </tbody></table></div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Record payment <span className="text-xs font-normal text-slate-500">(pending until verified by MD/CEO)</span></h2>
        <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); if (await post('/api/finance/payments', { ...payForm, amount: Number(payForm.amount), status: 'PENDING', chargeId: payForm.chargeId || undefined }, 'Payment recorded as PENDING (awaiting approval)')) setPayForm({ amount: '', mode: 'CASH', reference: '', notes: '', chargeId: '' }); }}>
          <input className="input" type="number" min="1" step="0.01" placeholder="Amount" aria-label="Payment amount" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
          <select className="input" aria-label="Payment mode" value={payForm.mode} onChange={(e) => setPayForm({ ...payForm, mode: e.target.value })}>{MODES.map((m) => <option key={m}>{m}</option>)}</select>
          <select className="input sm:col-span-2" aria-label="Allocate to charge" value={payForm.chargeId} onChange={(e) => setPayForm({ ...payForm, chargeId: e.target.value })}><option value="">Allocate to charge (optional)</option>{charges.map((c: any) => <option key={c.id} value={c.id}>{c.description} (₹{Number(c.amount).toLocaleString('en-IN')})</option>)}</select>
          <input className="input" placeholder="Reference" value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} />
          <input className="input" placeholder="Notes" value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} />
          <button className="btn-primary sm:col-span-2">Record payment (PENDING)</button>
        </form>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th className="text-right">Amount</th><th>Mode</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {payments.map((p: any) => (
            <tr key={p.id}>
              <td className="whitespace-nowrap">{new Date(p.receivedAt).toLocaleDateString('en-IN')}</td>
              <td className="text-right whitespace-nowrap">₹{Number(p.amount).toLocaleString('en-IN')}</td>
              <td>{p.mode}</td>
              <td><StatusBadge status={p.status} />{isRefundReq(p) && <span className="badge badge-muted ml-1">refund request</span>}</td>
              <td>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {canApprove && p.status === 'PENDING' && !isRefundReq(p) && <button className="text-xs text-green-700 hover:underline" onClick={() => patch(`/api/finance/payments/${p.id}`, { status: 'RECEIVED' }, 'Payment marked RECEIVED')}>Mark received</button>}
                  {canApprove && isRefundReq(p) && <>
                    <button className="text-xs text-green-700 hover:underline" onClick={() => patch(`/api/finance/payments/${p.id}`, { status: 'REFUNDED' }, 'Refund approved')}>Approve refund</button>
                    <button className="text-xs text-red-700 hover:underline" onClick={() => patch(`/api/finance/payments/${p.id}`, { status: 'FAILED' }, 'Refund rejected')}>Reject</button>
                  </>}
                  {p.status === 'RECEIVED' && <button className="text-xs text-amber-700 hover:underline" onClick={async () => { const amt = prompt('Refund amount', String(p.amount)); if (!amt) return; await post(`/api/finance/payments/${p.id}/refund`, { amount: Number(amt), reason: 'Refund requested' }, 'Refund request created (pending MD/CEO approval)'); }}>Request refund</button>}
                  <button className="text-xs text-brand-700 hover:underline" onClick={async () => { const r = await fetch(`/api/finance/payments/${p.id}/receipt`); const d = await r.json().catch(() => ({})); if (r.ok) setReceipt(d.receipt); else setErr(d.error || 'Receipt failed'); }}>Receipt</button>
                  <a className="text-xs text-slate-700 hover:underline" href={`/api/finance/payments/${p.id}/receipt?download=1`} target="_blank" rel="noreferrer">Download</a>
                </div>
                {!canApprove && p.status === 'PENDING' && <div className="text-[11px] text-slate-500 mt-1">{isRefundReq(p) ? 'Awaiting MD/CEO' : 'Awaiting MD/CEO'}</div>}
              </td>
            </tr>
          ))}
          {!loading && payments.length === 0 && <tr><td colSpan={5} className="py-6 text-slate-500">No payments yet.</td></tr>}
        </tbody></table></div>
      </div>
    </div>

    {receipt && <div className="card p-5">
      <div className="flex justify-between items-start gap-2"><h2 className="font-semibold">Receipt {receipt.receiptNo}</h2><button className="btn-secondary text-xs" onClick={() => setReceipt(null)}>Close</button></div>
      <div className="text-sm mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
        <div>Payment ID: <span className="break-all">{receipt.paymentId}</span></div>
        <div>Amount: {receipt.currency} {Number(receipt.amount).toLocaleString('en-IN')}</div>
        <div>Mode: {receipt.mode}</div><div>Status: {receipt.status}</div>
        <div>Reference: {receipt.reference || '-'}</div><div>Date: {new Date(receipt.receivedAt).toLocaleString('en-IN')}</div>
      </div>
      <a className="btn-secondary text-xs inline-block mt-3" href={'/api/finance/payments/' + receipt.paymentId + '/receipt?download=1'} target="_blank" rel="noreferrer">Download receipt</a>
    </div>}

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Cash/Bank reconciliation</h2>
        {canApprove ? (
          <form className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4" onSubmit={async (e) => { e.preventDefault(); await post('/api/finance/reconciliation', reconForm, 'Reconciliation recorded (audited)'); }}>
            <input className="input" type="date" aria-label="Period start" value={reconForm.periodStart} onChange={(e) => setReconForm({ ...reconForm, periodStart: e.target.value })} required />
            <input className="input" type="date" aria-label="Period end" value={reconForm.periodEnd} onChange={(e) => setReconForm({ ...reconForm, periodEnd: e.target.value })} required />
            <select className="input" aria-label="Mode" value={reconForm.mode} onChange={(e) => setReconForm({ ...reconForm, mode: e.target.value })}><option value="">All modes</option>{MODES.map((m) => <option key={m}>{m}</option>)}</select>
            <input className="input" placeholder="Notes" value={reconForm.notes} onChange={(e) => setReconForm({ ...reconForm, notes: e.target.value })} />
            <button className="btn-primary sm:col-span-2">Record reconciliation</button>
          </form>
        ) : <p className="text-xs text-slate-500 mb-4">Recording a reconciliation is limited to MD / CEO approvers.</p>}
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Mode</th><th className="text-right">Received</th><th className="text-right">Pending</th><th className="text-right">Refunded</th><th className="text-right">Failed</th></tr></thead><tbody>
          {Object.entries(recon?.byMode || {}).map(([mode, v]: any) => (<tr key={mode}><td>{mode}</td><td className="text-right">₹{Number(v.received || 0).toLocaleString('en-IN')}</td><td className="text-right">₹{Number(v.pending || 0).toLocaleString('en-IN')}</td><td className="text-right">₹{Number(v.refunded || 0).toLocaleString('en-IN')}</td><td className="text-right">₹{Number(v.failed || 0).toLocaleString('en-IN')}</td></tr>))}
          {Object.keys(recon?.byMode || {}).length === 0 && <tr><td colSpan={5} className="py-6 text-slate-500">No reconciliation data yet.</td></tr>}
        </tbody></table></div>
      </div>
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Outstanding balances</h2>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Charge</th><th className="text-right">Amount</th><th className="text-right">Allocated</th><th className="text-right">Outstanding</th><th>Status</th></tr></thead><tbody>
          {charges.map((c: any) => { const alloc = (c.allocations || []).filter((a: any) => a.payment?.status === 'RECEIVED').reduce((s: number, a: any) => s + Number(a.amount), 0); const out = Math.max(0, Number(c.amount) - alloc); return <tr key={c.id}><td className="min-w-[150px]">{c.description}</td><td className="text-right whitespace-nowrap">₹{Number(c.amount).toLocaleString('en-IN')}</td><td className="text-right whitespace-nowrap">₹{alloc.toLocaleString('en-IN')}</td><td className="text-right whitespace-nowrap font-medium">₹{out.toLocaleString('en-IN')}</td><td><StatusBadge status={c.status} /></td></tr>; })}
          {!loading && charges.length === 0 && <tr><td colSpan={5} className="py-6 text-slate-500">No charges.</td></tr>}
        </tbody></table></div>
      </div>
    </div>
  </div>;
}
