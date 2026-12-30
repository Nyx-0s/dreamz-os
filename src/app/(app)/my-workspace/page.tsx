'use client';
import { useEffect, useState } from 'react';
import { SelfAttendance } from '@/components/self-attendance';

export default function MyWorkspacePage() {
  const [data, setData] = useState<any>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [leaveForm, setLeaveForm] = useState({ type:'PAID', startDate:'', endDate:'', reason:'' });
  const [breaks, setBreaks] = useState<any[]>([]);
  const [breakType, setBreakType] = useState('BREAK');

  async function load() {
    setErr('');
    const res = await fetch('/api/hrms/self-service');
    const d = await res.json();
    if (!res.ok) { setErr(d.error || 'Failed to load'); return; }
    setData(d);
    const b = await fetch('/api/hrms/breaks').then(r=>r.json()).catch(()=>({breaks:[]}));
    setBreaks(exec ? [] : (b.breaks || []));
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    fetch('/api/auth/session').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.user?.roles) setRoles(j.user.roles); }).catch(() => {});
  }, []);
  // MD and CEO do not use employee self-service (attendance, breaks, leave, payslips) — only tasks, CRM and documents.
  const exec = roles.includes('MD') || roles.includes('CEO');

  async function submitLeave(e: any) {
    e.preventDefault(); setErr(''); setMsg('');
    if (!data?.employee?.id) return setErr('No linked employee profile');
    const res = await fetch('/api/hrms/leaves', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ employeeId: data.employee.id, ...leaveForm }) });
    const d = await res.json();
    if (!res.ok) { setErr(d.error || 'Failed'); return; }
    setMsg('Leave request submitted');
    setLeaveForm({ type:'PAID', startDate:'', endDate:'', reason:'' });
    await load();
  }

  async function ackPolicy(policyId: string) {
    setErr(''); setMsg('');
    if (!data?.employee?.id) return;
    const res = await fetch('/api/hrms/policies/' + policyId + '/ack', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ employeeId: data.employee.id }) });
    const d = await res.json();
    if (!res.ok) { setErr(d.error || 'Failed'); return; }
    setMsg('Policy acknowledged');
    await load();
  }

  async function startBreak() {
    setErr(''); setMsg('');
    const res = await fetch('/api/hrms/breaks', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ type: breakType }) });
    const d = await res.json().catch(()=>({}));
    if (!res.ok) { setErr(d.error || 'Failed to start break'); return; }
    setMsg('Break started');
    await load();
  }

  async function endBreak(id: string) {
    setErr(''); setMsg('');
    const res = await fetch('/api/hrms/breaks/'+id, { method:'PATCH' });
    const d = await res.json().catch(()=>({}));
    if (!res.ok) { setErr(d.error || 'Failed to end break'); return; }
    setMsg('Break ended');
    await load();
  }

  if (!data && !err) return <div className="text-sm text-slate-500">Loading...</div>;
  const emp = data?.employee;
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">My Workspace</h1><p className="text-sm text-slate-500">{exec ? 'Your profile, documents and policy acknowledgements.' : 'Your profile, attendance, leave, payslips, documents and policy acknowledgements.'}</p></div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}

      {!emp && <div className="card p-5 text-sm text-slate-600">No employee profile is linked to this account. Ask HR/Admin to link your user to an employee record.</div>}

      {emp && <>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="card p-5"><div className="text-sm text-slate-500">Name</div><div className="font-semibold mt-1">{emp.name}</div><div className="text-xs text-slate-500 mt-1">{emp.email || ''}</div></div>
          <div className="card p-5"><div className="text-sm text-slate-500">Department / Role</div><div className="font-semibold mt-1">{emp.department || '-'} / {emp.designation || '-'}</div></div>
          <div className="card p-5"><div className="text-sm text-slate-500">Manager</div><div className="font-semibold mt-1">{emp.manager?.name || '-'}</div></div>
          <div className="card p-5"><div className="text-sm text-slate-500">Status</div><div className="font-semibold mt-1">{emp.status}</div></div>
        </div>

        {!exec && <SelfAttendance />}

        {!exec && (<div className="card p-5">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div><h2 className="font-semibold">Breaks</h2><p className="text-xs text-slate-500">Start/end your break (logged).</p></div>
            <div className="flex gap-2 items-center">
              <select className="passport-input" value={breakType} onChange={e=>setBreakType(e.target.value)}><option value="BREAK">Break</option><option value="LUNCH">Lunch</option><option value="PERSONAL">Personal</option></select>
              <button className="passport-btn" onClick={startBreak}>Start break</button>
            </div>
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Type</th><th>Started</th><th>Ended</th><th>Duration</th><th>Action</th></tr></thead><tbody>
            {breaks.map((b:any)=>{ const mins = b.endedAt ? Math.round((new Date(b.endedAt).getTime()-new Date(b.startedAt).getTime())/60000) : null; return <tr key={b.id}><td>{b.type}</td><td>{new Date(b.startedAt).toLocaleString()}</td><td>{b.endedAt ? new Date(b.endedAt).toLocaleString() : <span className="text-amber-700 font-medium">Active</span>}</td><td>{mins!=null ? `${mins} min` : '-'}</td><td>{!b.endedAt && <button className="underline text-[#7a1f2d] text-xs" onClick={()=>endBreak(b.id)}>End break</button>}</td></tr>; })}
            {breaks.length===0 && <tr><td colSpan={5} className="text-slate-500 py-4">No breaks logged.</td></tr>}
          </tbody></table></div>
        </div>)}

        {!exec && (<div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="card p-5">
            <h2 className="font-semibold mb-3">Leave balances ({new Date().getFullYear()})</h2>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Type</th><th>Allowance</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
              {(data.balances||[]).map((b:any)=><tr key={b.leaveType}><td>{b.leaveType}</td><td>{b.allowance}</td><td>{b.usedDays}</td><td>{b.remaining ?? 'N/A'}</td></tr>)}
            </tbody></table></div>
          </div>
          <div className="card p-5">
            <h2 className="font-semibold mb-3">Request leave</h2>
            <form className="grid grid-cols-2 gap-3" onSubmit={submitLeave}>
              <select className="input" value={leaveForm.type} onChange={e=>setLeaveForm({...leaveForm,type:e.target.value})} aria-label="Leave type"><option value="PAID">Paid leave</option></select>
              <input className="input" placeholder="Reason" value={leaveForm.reason} onChange={e=>setLeaveForm({...leaveForm,reason:e.target.value})} />
              <input className="input" type="date" value={leaveForm.startDate} onChange={e=>setLeaveForm({...leaveForm,startDate:e.target.value})} required />
              <input className="input" type="date" value={leaveForm.endDate} onChange={e=>setLeaveForm({...leaveForm,endDate:e.target.value})} required />
              <button className="btn-primary col-span-2">Submit leave request</button>
            </form>
          </div>
        </div>)}

        {!exec && (<div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="card p-5">
            <h2 className="font-semibold mb-3">My leave history</h2>
            <div className="space-y-2">{(data.leaves||[]).map((l:any)=>(<div key={l.id} className="border rounded p-3 text-sm"><div className="font-medium">{l.type} - {l.status}</div><div className="text-xs text-slate-500">{new Date(l.startDate).toLocaleDateString()} to {new Date(l.endDate).toLocaleDateString()} {l.decisionNote ? ('- '+l.decisionNote) : ''}</div></div>))}{(data.leaves||[]).length===0 && <div className="text-sm text-slate-500">No leave requests.</div>}</div>
          </div>
          <div className="card p-5">
            <h2 className="font-semibold mb-3">My attendance</h2>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Status</th><th>Remarks</th></tr></thead><tbody>
              {(data.attendance||[]).slice(0,15).map((a:any)=><tr key={a.id}><td>{new Date(a.date).toLocaleDateString()}</td><td>{a.status}</td><td>{a.remarks||'-'}</td></tr>)}
              {(data.attendance||[]).length===0 && <tr><td colSpan={3} className="py-4 text-slate-500">No attendance records.</td></tr>}
            </tbody></table></div>
          </div>
        </div>)}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {!exec && (<div className="card p-5">
            <h2 className="font-semibold mb-3">My payslips</h2>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Payslip</th><th>Period</th><th>Net</th><th>Status</th><th></th></tr></thead><tbody>
              {(data.payslips||[]).map((p:any)=><tr key={p.id}><td>{p.payslipNo}</td><td>{new Date(p.periodStart).toLocaleDateString()} - {new Date(p.periodEnd).toLocaleDateString()}</td><td>Rs {Number(p.netAmount).toLocaleString('en-IN')}</td><td>{p.status}</td><td><a className="text-xs text-brand-700 hover:underline" href={'/api/hrms/payslips/'+p.id+'/download'} target="_blank" rel="noreferrer">Download</a></td></tr>)}
              {(data.payslips||[]).length===0 && <tr><td colSpan={5} className="py-4 text-slate-500">No payslips.</td></tr>}
            </tbody></table></div>
          </div>)}
          <div className="card p-5">
            <h2 className="font-semibold mb-3">My documents</h2>
            <div className="space-y-2">{(data.documents||[]).map((d:any)=>(<div key={d.id} className="border rounded p-2 text-sm flex items-start justify-between gap-2"><div><span className="font-medium">{d.type}</span>: {d.title}</div>{d.storageKey && <a className="text-xs text-brand-700 hover:underline" href={'/api/hrms/employee-docs/'+d.id+'/download'} target="_blank" rel="noreferrer">Download</a>}</div>))}{(data.documents||[]).length===0 && <div className="text-sm text-slate-500">No documents.</div>}</div>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Policy acknowledgements</h2>
          <div className="space-y-2">{(data.policies||[]).map((p:any)=>(<div key={p.id} className="border rounded p-3 text-sm flex items-start justify-between gap-3"><div><div className="font-medium">{p.title} <span className="text-xs text-slate-500">v{p.version||'1'}</span></div><div className="text-xs text-slate-500">{p.acknowledged ? 'Acknowledged '+(p.acknowledgedAt ? new Date(p.acknowledgedAt).toLocaleString() : '') : 'Not acknowledged'}</div></div>{!p.acknowledged && <button className="btn-secondary text-xs" onClick={()=>ackPolicy(p.id)}>Acknowledge</button>}</div>))}{(data.policies||[]).length===0 && <div className="text-sm text-slate-500">No active policies.</div>}</div>
        </div>
      </>}
    </div>
  );
}
