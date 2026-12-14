'use client';
import { useEffect, useState } from 'react';

export default function FinancePage() {
  const [charges, setCharges] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [msg,setMsg]=useState(''); const [err,setErr]=useState('');
  const [chargeForm,setChargeForm]=useState({description:'',amount:'',dueDate:''});
  const [payForm,setPayForm]=useState({amount:'',mode:'CASH',reference:'',notes:'',chargeId:''});
  const [receipt,setReceipt]=useState<any>(null);
  const [recon,setRecon]=useState<any>(null);
  const [reconForm,setReconForm]=useState({periodStart:'',periodEnd:'',mode:'',notes:''});

  async function load(){
    const [c,p,r,rec]=await Promise.all([fetch('/api/finance/charges').then(r=>r.json()).catch(()=>({charges:[]})),fetch('/api/finance/payments').then(r=>r.json()).catch(()=>({payments:[]})),fetch('/api/finance/reports').then(r=>r.json()).catch(()=>({report:null})),fetch('/api/finance/reconciliation').then(r=>r.json()).catch(()=>({}))]);
    setCharges(c.charges||[]); setPayments(p.payments||[]); setReport(r.report||null); setRecon(rec);
  }
  useEffect(()=>{load();},[]);
  async function post(url:string,body:any,okMsg:string){ setErr(''); setMsg(''); const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await res.json(); if(!res.ok){setErr(d.error||'Failed'); return false;} setMsg(okMsg); await load(); return true; }
  async function patch(url:string,body:any,okMsg:string){ setErr(''); setMsg(''); const res=await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await res.json(); if(!res.ok){setErr(d.error||'Failed'); return false;} setMsg(okMsg); await load(); return true; }

  return <div className="space-y-6">
    <div className="flex items-start justify-between gap-4 flex-wrap"><div><h1 className="text-2xl font-bold">Finance & Collections</h1><p className="text-sm text-slate-500">Charges, payments, allocations, receipts, refunds, outstanding balances, collection reporting. Unverified payments remain PENDING until marked RECEIVED.</p></div><div className="flex gap-2"><a className="btn-secondary" href="/api/finance/exports/payments" target="_blank" rel="noreferrer">Export payments CSV</a><a className="btn-secondary" href="/api/finance/exports/charges" target="_blank" rel="noreferrer">Export charges CSV</a></div></div>
    {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
    {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}

    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
      {[['Total charged',`₹${Number(report?.totalCharged||0).toLocaleString('en-IN')}`],['Received',`₹${Number(report?.totalReceived||0).toLocaleString('en-IN')}`],['Refunded',`₹${Number(report?.totalRefunded||0).toLocaleString('en-IN')}`],['Pending (unverified)',`₹${Number(report?.totalPending||0).toLocaleString('en-IN')}`],['Outstanding',`₹${Number(report?.outstanding||0).toLocaleString('en-IN')}`]].map(([l,v])=> <div key={String(l)} className="card p-5"><div className="text-sm text-slate-500">{l}</div><div className="text-2xl font-bold mt-2">{v}</div></div>)}
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Create charge / invoice</h2>
        <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/finance/charges',{...chargeForm,amount:Number(chargeForm.amount)},'Charge created')) setChargeForm({description:'',amount:'',dueDate:''});}}>
          <input className="input col-span-2" placeholder="Description" value={chargeForm.description} onChange={e=>setChargeForm({...chargeForm,description:e.target.value})} required />
          <input className="input" type="number" placeholder="Amount (INR)" value={chargeForm.amount} onChange={e=>setChargeForm({...chargeForm,amount:e.target.value})} required />
          <input className="input" type="date" value={chargeForm.dueDate} onChange={e=>setChargeForm({...chargeForm,dueDate:e.target.value})} />
          <button className="btn-primary col-span-2">Create charge</button>
        </form>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Description</th><th>Amount</th><th>Allocated</th><th>Status</th></tr></thead><tbody>
          {charges.map((c:any)=>{const alloc=(c.allocations||[]).reduce((s:number,a:any)=>s+Number(a.amount),0); return <tr key={c.id}><td>{c.description}</td><td>₹{Number(c.amount).toLocaleString('en-IN')}</td><td>₹{alloc.toLocaleString('en-IN')}</td><td>{c.status}</td></tr>;})}
          {charges.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No charges yet.</td></tr>}
        </tbody></table></div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Record payment (pending until verified)</h2>
        <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/finance/payments',{...payForm,amount:Number(payForm.amount),status:'PENDING'},'Payment recorded as PENDING (not verified)')) setPayForm({amount:'',mode:'CASH',reference:'',notes:'',chargeId:''});}}>
          <input className="input" type="number" placeholder="Amount" value={payForm.amount} onChange={e=>setPayForm({...payForm,amount:e.target.value})} required />
          <select className="input" value={payForm.mode} onChange={e=>setPayForm({...payForm,mode:e.target.value})}>{['CASH','BANK','ONLINE','CHEQUE','OTHER'].map(m=><option key={m}>{m}</option>)}</select>
          <select className="input col-span-2" value={payForm.chargeId} onChange={e=>setPayForm({...payForm,chargeId:e.target.value})}><option value="">Allocate to charge (optional)</option>{charges.map((c:any)=><option key={c.id} value={c.id}>{c.description} (₹{Number(c.amount).toLocaleString('en-IN')})</option>)}</select>
          <input className="input" placeholder="Reference" value={payForm.reference} onChange={e=>setPayForm({...payForm,reference:e.target.value})} />
          <input className="input" placeholder="Notes" value={payForm.notes} onChange={e=>setPayForm({...payForm,notes:e.target.value})} />
          <button className="btn-primary col-span-2">Record payment (PENDING)</button>
        </form>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Amount</th><th>Mode</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {payments.map((p:any)=>(<tr key={p.id}><td>{new Date(p.receivedAt).toLocaleDateString()}</td><td>₹{Number(p.amount).toLocaleString('en-IN')}</td><td>{p.mode}</td><td>{p.status}</td><td className="space-x-2">{p.status==='PENDING' && <button className="text-xs text-green-700 hover:underline" onClick={()=>patch(`/api/finance/payments/${p.id}`,{status:'RECEIVED'},'Payment marked RECEIVED')}>Mark received</button>}{p.status==='RECEIVED' && <button className="text-xs text-amber-700 hover:underline" onClick={async()=>{const amt=prompt('Refund amount', String(p.amount)); if(!amt) return; await post(`/api/finance/payments/${p.id}/refund`,{amount:Number(amt),reason:'Refund requested'},'Refund request created (pending approval)');}}>Request refund</button>}{p.status==='PENDING' && String(p.reference||'').startsWith('REFUND_REQ:') && <><button className="text-xs text-green-700 hover:underline" onClick={()=>patch(`/api/finance/payments/${p.id}`,{status:'REFUNDED'},'Refund approved')}>Approve refund</button><button className="text-xs text-red-700 hover:underline" onClick={()=>patch(`/api/finance/payments/${p.id}`,{status:'FAILED'},'Refund rejected')}>Reject</button></>}{p.status==='PENDING' && !String(p.reference||'').startsWith('REFUND_REQ:') && <button className="text-xs text-green-700 hover:underline" onClick={()=>patch(`/api/finance/payments/${p.id}`,{status:'RECEIVED'},'Payment marked RECEIVED')}>Mark received</button>}<button className="text-xs text-brand-700 hover:underline" onClick={async()=>{const r=await fetch(`/api/finance/payments/${p.id}/receipt`); const d=await r.json(); if(r.ok) setReceipt(d.receipt); else setErr(d.error||'Receipt failed');}}>Receipt</button><a className="text-xs text-slate-700 hover:underline" href={`/api/finance/payments/${p.id}/receipt?download=1`} target="_blank" rel="noreferrer">Download</a></td></tr>))}
          {payments.length===0 && <tr><td colSpan={5} className="py-4 text-slate-500">No payments yet.</td></tr>}
        </tbody></table></div>
      </div>
    </div>

    {receipt && <div className="card p-5"><div className="flex justify-between items-start"><h2 className="font-semibold">Receipt {receipt.receiptNo}</h2><button className="btn-secondary text-xs" onClick={()=>setReceipt(null)}>Close</button></div><div className="text-sm mt-3 space-y-1"><div>Payment ID: {receipt.paymentId}</div><div>Amount: {receipt.currency} {Number(receipt.amount).toLocaleString('en-IN')}</div><div>Mode: {receipt.mode}</div><div>Status: {receipt.status}</div><div>Reference: {receipt.reference || '-'}</div><div>Date: {new Date(receipt.receivedAt).toLocaleString()}</div></div><a className="btn-secondary text-xs inline-block mt-3" href={'/api/finance/payments/'+receipt.paymentId+'/receipt?download=1'} target="_blank" rel="noreferrer">Download receipt</a></div>}

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Cash/Bank reconciliation</h2>
        <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); await post('/api/finance/reconciliation', reconForm, 'Reconciliation recorded (audited)');}}>
          <input className="input" type="date" value={reconForm.periodStart} onChange={e=>setReconForm({...reconForm,periodStart:e.target.value})} required />
          <input className="input" type="date" value={reconForm.periodEnd} onChange={e=>setReconForm({...reconForm,periodEnd:e.target.value})} required />
          <select className="input" value={reconForm.mode} onChange={e=>setReconForm({...reconForm,mode:e.target.value})}><option value="">All modes</option>{['CASH','BANK','ONLINE','CHEQUE','OTHER'].map(m=><option key={m}>{m}</option>)}</select>
          <input className="input" placeholder="Notes" value={reconForm.notes} onChange={e=>setReconForm({...reconForm,notes:e.target.value})} />
          <button className="btn-primary col-span-2">Record reconciliation</button>
        </form>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Mode</th><th>Received</th><th>Pending</th><th>Refunded</th><th>Failed</th></tr></thead><tbody>
          {Object.entries(recon?.byMode||{}).map(([mode,v]:any)=>(<tr key={mode}><td>{mode}</td><td>₹{Number(v.received||0).toLocaleString('en-IN')}</td><td>₹{Number(v.pending||0).toLocaleString('en-IN')}</td><td>₹{Number(v.refunded||0).toLocaleString('en-IN')}</td><td>₹{Number(v.failed||0).toLocaleString('en-IN')}</td></tr>))}
          {Object.keys(recon?.byMode||{}).length===0 && <tr><td colSpan={5} className="py-4 text-slate-500">No reconciliation data.</td></tr>}
        </tbody></table></div>
      </div>
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Outstanding balances</h2>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Charge</th><th>Amount</th><th>Allocated</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>
          {charges.map((c:any)=>{const alloc=(c.allocations||[]).reduce((s:number,a:any)=>s+Number(a.amount),0); const out=Math.max(0,Number(c.amount)-alloc); return <tr key={c.id}><td>{c.description}</td><td>₹{Number(c.amount).toLocaleString('en-IN')}</td><td>₹{alloc.toLocaleString('en-IN')}</td><td>₹{out.toLocaleString('en-IN')}</td><td>{c.status}</td></tr>;})}
          {charges.length===0 && <tr><td colSpan={5} className="py-4 text-slate-500">No charges.</td></tr>}
        </tbody></table></div>
      </div>
    </div>
  </div>;
}
