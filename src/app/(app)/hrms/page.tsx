'use client';
import { useEffect, useState } from 'react';

export default function HrmsPage() {
  const [employees, setEmployees] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const [empForm, setEmpForm] = useState({ firstName:'', lastName:'', email:'', department:'', designation:'', phone:'', managerId:'' });
  const [attForm, setAttForm] = useState({ employeeId:'', date:new Date().toISOString().slice(0,10), status:'PRESENT', remarks:'' });
  const [leaveForm, setLeaveForm] = useState({ employeeId:'', type:'CASUAL', startDate:'', endDate:'', reason:'' });
  const [runForm, setRunForm] = useState({ periodStart:'', periodEnd:'', notes:'' });
  const [itemForm, setItemForm] = useState({ payrollRunId:'', employeeId:'', grossAmount:'', deductions:'0', netAmount:'' });
  const [payForm, setPayForm] = useState({ payrollItemId:'', amount:'', mode:'BANK', reference:'', notes:'' });
  const [calcForm, setCalcForm] = useState({ basicSalary:'', earningName:'Allowance', earningAmount:'', deductionName:'Deduction', deductionAmount:'' });
  const [calcPreview, setCalcPreview] = useState<any>(null);
  const [policies,setPolicies]=useState<any[]>([]); const [payslips,setPayslips]=useState<any[]>([]); const [empDocs,setEmpDocs]=useState<any[]>([]);
  const [policyForm,setPolicyForm]=useState({title:'',content:'',version:'1.0'});
  const [docForm,setDocForm]=useState({employeeId:'',type:'NDA',title:'',fileName:''});
  const [docFile,setDocFile]=useState<File|null>(null);
  const [balanceEmployeeId, setBalanceEmployeeId] = useState('');
  const [balances, setBalances] = useState<any[]>([]);
  const [balanceYear, setBalanceYear] = useState(String(new Date().getFullYear()));
  const [leaveHistory, setLeaveHistory] = useState<any[]>([]);

  async function load() {
    const [e,a,l,r,p,ps,ed] = await Promise.all([
      fetch('/api/hrms/employees').then(r=>r.json()).catch(()=>({employees:[]})),
      fetch('/api/hrms/attendance').then(r=>r.json()).catch(()=>({records:[]})),
      fetch('/api/hrms/leaves').then(r=>r.json()).catch(()=>({leaves:[]})),
      fetch('/api/hrms/payroll-runs').then(r=>r.json()).catch(()=>({runs:[]})),
      fetch('/api/hrms/policies').then(r=>r.json()).catch(()=>({policies:[]})),
      fetch('/api/hrms/payslips').then(r=>r.json()).catch(()=>({payslips:[]})),
      fetch('/api/hrms/employee-docs').then(r=>r.json()).catch(()=>({documents:[]})),
    ]);
    setEmployees(e.employees||[]); setAttendance(a.records||[]); setLeaves(l.leaves||[]); setRuns(r.runs||[]); setPolicies(p.policies||[]); setPayslips(ps.payslips||[]); setEmpDocs(ed.documents||[]);
    setAttForm(f=>({...f, employeeId:f.employeeId || e.employees?.[0]?.id || ''}));
    setLeaveForm(f=>({...f, employeeId:f.employeeId || e.employees?.[0]?.id || ''}));
    setItemForm(f=>({...f, employeeId:f.employeeId || e.employees?.[0]?.id || '', payrollRunId:f.payrollRunId || r.runs?.[0]?.id || ''}));
  }
  useEffect(()=>{ load(); }, []);
  async function post(url:string, body:any, okMsg:string) { setErr(''); setMsg(''); const res = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await res.json(); if(!res.ok){setErr(d.error||'Failed'); return false;} setMsg(okMsg); await load(); return true; }
  async function patch(url:string, body:any, okMsg:string) { setErr(''); setMsg(''); const res = await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await res.json(); if(!res.ok){setErr(d.error||'Failed'); return false;} setMsg(okMsg); await load(); return true; }
  async function loadBalances(employeeId: string) {
    if(!employeeId){ setBalances([]); setLeaveHistory([]); return; }
    setErr('');
    const [b,h] = await Promise.all([
      fetch('/api/hrms/leaves/balances?employeeId='+encodeURIComponent(employeeId)+'&year='+encodeURIComponent(balanceYear)).then(r=>r.json()).catch(()=>({balances:[]})),
      fetch('/api/hrms/leaves?employeeId='+encodeURIComponent(employeeId)).then(r=>r.json()).catch(()=>({leaves:[]})),
    ]);
    if (b.error) setErr(b.error); else setBalances(b.balances||[]);
    setLeaveHistory(h.leaves||[]);
  }

  const allItems = runs.flatMap((r:any)=> (r.items||[]).map((i:any)=> ({...i, runId:r.id})));

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">HRMS</h1><p className="text-sm text-slate-500">Employees, attendance, leave approvals, payroll runs/items, cash/bank payroll payments.</p></div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Employee CRUD</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/hrms/employees', {...empForm, managerId: empForm.managerId||undefined}, 'Employee created')) setEmpForm({firstName:'',lastName:'',email:'',department:'',designation:'',phone:'',managerId:''});}}>
            <input className="input" placeholder="First name" value={empForm.firstName} onChange={e=>setEmpForm({...empForm,firstName:e.target.value})} required />
            <input className="input" placeholder="Last name" value={empForm.lastName} onChange={e=>setEmpForm({...empForm,lastName:e.target.value})} />
            <input className="input" placeholder="Email" value={empForm.email} onChange={e=>setEmpForm({...empForm,email:e.target.value})} />
            <input className="input" placeholder="Phone" value={empForm.phone} onChange={e=>setEmpForm({...empForm,phone:e.target.value})} />
            <input className="input" placeholder="Department" value={empForm.department} onChange={e=>setEmpForm({...empForm,department:e.target.value})} />
            <input className="input" placeholder="Designation" value={empForm.designation} onChange={e=>setEmpForm({...empForm,designation:e.target.value})} />
            <select className="input col-span-2" value={empForm.managerId} onChange={e=>setEmpForm({...empForm,managerId:e.target.value})}><option value="">Reporting manager (optional)</option>{employees.map((m:any)=><option key={m.id} value={m.id}>{m.firstName} {m.lastName||''} ({m.department||'No dept'})</option>)}</select>
            <button className="btn-primary col-span-2">Add employee</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Dept</th><th>Designation</th><th>Status</th></tr></thead><tbody>
            {employees.map((e:any)=><tr key={e.id}><td>{e.firstName} {e.lastName||''}</td><td>{e.department||'-'}</td><td>{e.designation||'-'}</td><td>{e.status}</td></tr>)}
            {employees.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No employees yet.</td></tr>}
          </tbody></table></div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Attendance marking</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); await post('/api/hrms/attendance', attForm, 'Attendance marked');}}>
            <select className="input col-span-2" value={attForm.employeeId} onChange={e=>setAttForm({...attForm,employeeId:e.target.value})} required><option value="">Select employee</option>{employees.map((e:any)=><option key={e.id} value={e.id}>{e.firstName} {e.lastName||''}</option>)}</select>
            <input className="input" type="date" value={attForm.date} onChange={e=>setAttForm({...attForm,date:e.target.value})} required />
            <select className="input" value={attForm.status} onChange={e=>setAttForm({...attForm,status:e.target.value})}>{['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE'].map(s=><option key={s}>{s}</option>)}</select>
            <input className="input col-span-2" placeholder="Remarks" value={attForm.remarks} onChange={e=>setAttForm({...attForm,remarks:e.target.value})} />
            <button className="btn-primary col-span-2">Mark attendance</button>
          </form>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Employee</th><th>Status</th><th>Correction</th></tr></thead><tbody>
            {attendance.slice(0,10).map((a:any)=><tr key={a.id}><td>{new Date(a.date).toLocaleDateString()}</td><td>{a.employee?.firstName} {a.employee?.lastName||''}</td><td>{a.status}{a.remarks ? <div className="text-xs text-slate-500">{a.remarks}</div> : null}</td><td><div className="flex gap-1 flex-wrap">{['PRESENT','ABSENT','LATE','HALF_DAY'].map(st => <button key={st} className="btn-secondary text-[10px] px-1 py-0.5" onClick={()=>patch(`/api/hrms/attendance/${a.id}`,{status:st, remarks:'Corrected in HRMS'},'Attendance corrected')}>{st}</button>)}</div></td></tr>)}
            {attendance.length===0 && <tr><td colSpan={4} className="py-4 text-slate-500">No attendance records.</td></tr>}
          </tbody></table></div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Leave requests & approval</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/hrms/leaves', leaveForm, 'Leave requested')) setLeaveForm(f=>({...f,reason:'',startDate:'',endDate:''}));}}>
            <select className="input col-span-2" value={leaveForm.employeeId} onChange={e=>setLeaveForm({...leaveForm,employeeId:e.target.value})} required><option value="">Select employee</option>{employees.map((e:any)=><option key={e.id} value={e.id}>{e.firstName} {e.lastName||''}</option>)}</select>
            <select className="input" value={leaveForm.type} onChange={e=>setLeaveForm({...leaveForm,type:e.target.value})}>{['CASUAL','SICK','EARNED','UNPAID'].map(t=><option key={t}>{t}</option>)}</select>
            <input className="input" placeholder="Reason" value={leaveForm.reason} onChange={e=>setLeaveForm({...leaveForm,reason:e.target.value})} />
            <input className="input" type="date" value={leaveForm.startDate} onChange={e=>setLeaveForm({...leaveForm,startDate:e.target.value})} required />
            <input className="input" type="date" value={leaveForm.endDate} onChange={e=>setLeaveForm({...leaveForm,endDate:e.target.value})} required />
            <button className="btn-primary col-span-2">Submit leave request</button>
          </form>
          <div className="space-y-2">{leaves.map((l:any)=>(<div key={l.id} className="border rounded p-3 text-sm flex items-start justify-between gap-3"><div><div className="font-medium">{l.employee?.firstName} {l.employee?.lastName||''} — {l.type}</div><div className="text-xs text-slate-500">{new Date(l.startDate).toLocaleDateString()} to {new Date(l.endDate).toLocaleDateString()} • {l.status}</div></div>{l.status==='PENDING' && <div className="flex gap-2"><button className="btn-secondary text-xs" onClick={()=>patch(`/api/hrms/leaves/${l.id}`,{status:'APPROVED'},'Leave approved')}>Approve</button><button className="btn-secondary text-xs" onClick={()=>patch(`/api/hrms/leaves/${l.id}`,{status:'REJECTED'},'Leave rejected')}>Reject</button></div>}</div>))}{leaves.length===0 && <div className="text-sm text-slate-500">No leave requests.</div>}</div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Payroll runs & payments (cash/bank)</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/hrms/payroll-runs', runForm, 'Payroll run created')) setRunForm({periodStart:'',periodEnd:'',notes:''});}}>
            <input className="input" type="date" value={runForm.periodStart} onChange={e=>setRunForm({...runForm,periodStart:e.target.value})} required />
            <input className="input" type="date" value={runForm.periodEnd} onChange={e=>setRunForm({...runForm,periodEnd:e.target.value})} required />
            <input className="input col-span-2" placeholder="Notes" value={runForm.notes} onChange={e=>setRunForm({...runForm,notes:e.target.value})} />
            <button className="btn-primary col-span-2">Create payroll run</button>
          </form>
          <div className="border-t pt-4 mb-4">
            <div className="text-sm font-medium mb-2">Payroll calculation preview (configurable; no statutory deductions configured)</div>
            <div className="grid grid-cols-2 gap-3 mb-2">
              <input className="input" placeholder="Basic salary" type="number" value={calcForm.basicSalary} onChange={e=>setCalcForm({...calcForm,basicSalary:e.target.value})} />
              <input className="input" placeholder="Earning amount (allowance)" type="number" value={calcForm.earningAmount} onChange={e=>setCalcForm({...calcForm,earningAmount:e.target.value})} />
              <input className="input" placeholder="Deduction amount" type="number" value={calcForm.deductionAmount} onChange={e=>setCalcForm({...calcForm,deductionAmount:e.target.value})} />
              <button type="button" className="btn-secondary" onClick={async()=>{ setErr(''); const components:any[]=[]; if(Number(calcForm.earningAmount)>0) components.push({name:calcForm.earningName||'Allowance',type:'EARNING',amount:Number(calcForm.earningAmount)}); if(Number(calcForm.deductionAmount)>0) components.push({name:calcForm.deductionName||'Deduction',type:'DEDUCTION',amount:Number(calcForm.deductionAmount)}); const res=await fetch('/api/hrms/payroll-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({basicSalary:Number(calcForm.basicSalary||0),components})}); const d=await res.json(); if(!res.ok){setErr(d.error||'Preview failed'); return;} setCalcPreview(d.preview); setItemForm(f=>({...f,grossAmount:String(d.preview.grossAmount),deductions:String(d.preview.deductions),netAmount:String(d.preview.netAmount)})); }}>Preview calculation</button>
            </div>
            {calcPreview && <div className="text-xs text-slate-600 mb-2">Gross: Rs {Number(calcPreview.grossAmount).toLocaleString('en-IN')} | Deductions: Rs {Number(calcPreview.deductions).toLocaleString('en-IN')} | Net: Rs {Number(calcPreview.netAmount).toLocaleString('en-IN')} <span className="text-slate-400">({calcPreview.statutoryNote})</span></div>}
          </div>
          <form className="grid grid-cols-2 gap-3 mb-4 border-t pt-4" onSubmit={async e=>{e.preventDefault(); await post(`/api/hrms/payroll-runs/${itemForm.payrollRunId}/items`, {employeeId:itemForm.employeeId,grossAmount:Number(itemForm.grossAmount),deductions:Number(itemForm.deductions||0),netAmount:Number(itemForm.netAmount)}, 'Payroll item added');}}>
            <select className="input" value={itemForm.payrollRunId} onChange={e=>setItemForm({...itemForm,payrollRunId:e.target.value})} required><option value="">Select run</option>{runs.map((r:any)=><option key={r.id} value={r.id}>{new Date(r.periodStart).toLocaleDateString()} - {new Date(r.periodEnd).toLocaleDateString()}</option>)}</select>
            <select className="input" value={itemForm.employeeId} onChange={e=>setItemForm({...itemForm,employeeId:e.target.value})} required><option value="">Select employee</option>{employees.map((e:any)=><option key={e.id} value={e.id}>{e.firstName} {e.lastName||''}</option>)}</select>
            <input className="input" placeholder="Gross" type="number" value={itemForm.grossAmount} onChange={e=>setItemForm({...itemForm,grossAmount:e.target.value})} required />
            <input className="input" placeholder="Deductions" type="number" value={itemForm.deductions} onChange={e=>setItemForm({...itemForm,deductions:e.target.value})} />
            <input className="input" placeholder="Net" type="number" value={itemForm.netAmount} onChange={e=>setItemForm({...itemForm,netAmount:e.target.value})} required />
            <button className="btn-primary">Add payroll item</button>
          </form>
          <form className="grid grid-cols-2 gap-3 mb-4 border-t pt-4" onSubmit={async e=>{e.preventDefault(); await post('/api/hrms/payroll-payments', {payrollItemId:payForm.payrollItemId, amount:Number(payForm.amount), mode:payForm.mode, reference:payForm.reference, notes:payForm.notes}, 'Payroll payment recorded');}}>
            <select className="input col-span-2" value={payForm.payrollItemId} onChange={e=>setPayForm({...payForm,payrollItemId:e.target.value})} required><option value="">Select payroll item</option>{allItems.map((i:any)=><option key={i.id} value={i.id}>{i.employee?.firstName} {i.employee?.lastName||''} — Net ₹{Number(i.netAmount).toLocaleString('en-IN')} ({i.status})</option>)}</select>
            <input className="input" placeholder="Amount" type="number" value={payForm.amount} onChange={e=>setPayForm({...payForm,amount:e.target.value})} required />
            <select className="input" value={payForm.mode} onChange={e=>setPayForm({...payForm,mode:e.target.value})}>{['CASH','BANK','ONLINE','CHEQUE','OTHER'].map(m=><option key={m}>{m}</option>)}</select>
            <input className="input col-span-2" placeholder="Reference / notes" value={payForm.reference} onChange={e=>setPayForm({...payForm,reference:e.target.value})} />
            <button className="btn-primary col-span-2">Record payment</button>
          </form>
          <div className="space-y-2">{runs.slice(0,8).map((r:any)=>(<div key={r.id} className="border rounded p-3 text-sm flex items-start justify-between gap-3"><div><div className="font-medium">{new Date(r.periodStart).toLocaleDateString()} - {new Date(r.periodEnd).toLocaleDateString()} ({r.status})</div><div className="text-xs text-slate-500">{r.items?.length||0} items</div></div><div className="flex gap-2">{r.status==='DRAFT' && <button className="btn-secondary text-xs" onClick={()=>patch(`/api/hrms/payroll-runs/${r.id}`,{status:'PROCESSED'},'Payroll run approved/processed')}>Approve/Process</button>}{r.status==='PROCESSED' && <button className="btn-secondary text-xs" onClick={()=>patch(`/api/hrms/payroll-runs/${r.id}`,{status:'PAID'},'Payroll run marked paid')}>Mark paid</button>}</div></div>))}{runs.length===0 && <div className="text-sm text-slate-500">No payroll runs yet.</div>}</div>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Leave balances & employee leave history</h2>
        <p className="text-sm text-slate-500 mb-3">Select an employee to calculate leave balances (configurable defaults) and view leave history. Manager/department-scoped approvals enforced server-side.</p>
        <div className="flex flex-wrap gap-3 mb-4">
          <select className="input" value={balanceEmployeeId} onChange={e=>{setBalanceEmployeeId(e.target.value); loadBalances(e.target.value);}}>
            <option value="">Select employee</option>
            {employees.map((e:any)=><option key={e.id} value={e.id}>{e.firstName} {e.lastName||''} ({e.department||'No dept'})</option>)}
          </select>
          <input className="input w-32" value={balanceYear} onChange={e=>setBalanceYear(e.target.value)} placeholder="Year" />
          <button className="btn-secondary" onClick={()=>loadBalances(balanceEmployeeId)}>Refresh</button>
        </div>
        {balances.length>0 && <div className="overflow-x-auto mb-4"><table className="table"><thead><tr><th>Type</th><th>Year</th><th>Allowance</th><th>Used</th><th>Remaining</th></tr></thead><tbody>
          {balances.map((b:any)=><tr key={b.leaveType}><td>{b.leaveType}</td><td>{b.year}</td><td>{b.allowance}</td><td>{b.usedDays}</td><td>{b.remaining ?? 'N/A'}</td></tr>)}
        </tbody></table></div>}
        {balanceEmployeeId && <div>
          <div className="text-sm font-medium mb-2">Leave history</div>
          <div className="space-y-2">{leaveHistory.map((l:any)=>(<div key={l.id} className="border rounded p-3 text-sm flex items-start justify-between gap-3"><div><div className="font-medium">{l.type} - {l.status}</div><div className="text-xs text-slate-500">{new Date(l.startDate).toLocaleDateString()} to {new Date(l.endDate).toLocaleDateString()} {l.decisionNote ? ('- ' + l.decisionNote) : ''}</div></div><div className="text-xs text-slate-500">{l.approverId ? 'Reviewed' : 'Pending'}</div></div>))}{leaveHistory.length===0 && <div className="text-sm text-slate-500">No leave history.</div>}</div>
        </div>}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Policies & NDAs / Offer docs (metadata)</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/hrms/policies', policyForm, 'Policy created')) setPolicyForm({title:'',content:'',version:'1.0'});}}>
            <input className="input" placeholder="Policy title" value={policyForm.title} onChange={e=>setPolicyForm({...policyForm,title:e.target.value})} required />
            <input className="input" placeholder="Version" value={policyForm.version} onChange={e=>setPolicyForm({...policyForm,version:e.target.value})} />
            <input className="input col-span-2" placeholder="Content / summary" value={policyForm.content} onChange={e=>setPolicyForm({...policyForm,content:e.target.value})} required />
            <button className="btn-primary col-span-2">Add policy</button>
          </form>
          <form className="grid grid-cols-2 gap-3 mb-4 border-t pt-4" onSubmit={async e=>{e.preventDefault(); setErr(''); setMsg(''); if(docFile){ const fd=new FormData(); fd.append('employeeId',docForm.employeeId); fd.append('type',docForm.type); fd.append('title',docForm.title); fd.append('file',docFile); const res=await fetch('/api/hrms/employee-docs/upload',{method:'POST',body:fd}); const d=await res.json(); if(!res.ok){setErr(d.error||'Upload failed'); return;} setMsg('Employee document uploaded'); setDocForm({employeeId:'',type:'NDA',title:'',fileName:''}); setDocFile(null); await load(); } else { if(await post('/api/hrms/employee-docs', docForm, 'Employee document record added')) setDocForm({employeeId:'',type:'NDA',title:'',fileName:''}); } }}>
            <select className="input col-span-2" value={docForm.employeeId} onChange={e=>setDocForm({...docForm,employeeId:e.target.value})} required><option value="">Select employee</option>{employees.map((e:any)=><option key={e.id} value={e.id}>{e.firstName} {e.lastName||''}</option>)}</select>
            <select className="input" value={docForm.type} onChange={e=>setDocForm({...docForm,type:e.target.value})}>{['NDA','OFFER_LETTER','POLICY_ACK','ID','CONTRACT','OTHER'].map(t=><option key={t}>{t}</option>)}</select>
            <input className="input" placeholder="Title" value={docForm.title} onChange={e=>setDocForm({...docForm,title:e.target.value})} required />
            <input className="input col-span-2" type="file" onChange={e=>setDocFile(e.target.files?.[0]||null)} />
            <button className="btn-primary col-span-2">Upload employee document</button>
          </form>
          <div className="space-y-2">{policies.map((p:any)=>(<div key={p.id} className="border rounded p-2 text-sm flex items-start justify-between gap-2"><div><div className="font-medium">{p.title} <span className="text-xs text-slate-500">v{p.version||'1'}</span></div><div className="text-xs text-slate-500">{p._count?.acknowledgements||0} acknowledgements</div></div><button className="btn-secondary text-xs" onClick={async()=>{ const employeeId = balanceEmployeeId || prompt('Employee ID (select in Leave balances first)') || ''; if(!employeeId) return; await post('/api/hrms/policies/'+p.id+'/ack',{employeeId},'Policy acknowledged'); }}>Acknowledge</button></div>))}{policies.length===0 && <div className="text-sm text-slate-500">No policies yet.</div>}</div>
          <div className="mt-3 space-y-2">{empDocs.slice(0,8).map((d:any)=>(<div key={d.id} className="border rounded p-2 text-sm flex items-start justify-between gap-2"><div><span className="font-medium">{d.type}</span>: {d.title} <span className="text-slate-500">- {d.employee?.firstName||''} {d.employee?.lastName||''}</span>{d.fileName ? <span className="text-xs text-slate-400"> ({d.fileName})</span> : null}</div>{d.storageKey && <a className="text-xs text-brand-700 hover:underline" href={'/api/hrms/employee-docs/'+d.id+'/download'} target="_blank" rel="noreferrer">Download</a>}</div>))}{empDocs.length===0 && <div className="text-sm text-slate-500">No employee documents.</div>}</div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Payslips</h2>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Payslip</th><th>Employee</th><th>Period</th><th>Net</th><th>Status</th><th>Action</th></tr></thead><tbody>
            {payslips.map((p:any)=><tr key={p.id}><td>{p.payslipNo}</td><td>{p.employee?.firstName} {p.employee?.lastName||''}</td><td>{new Date(p.periodStart).toLocaleDateString()} - {new Date(p.periodEnd).toLocaleDateString()}</td><td>Rs {Number(p.netAmount).toLocaleString('en-IN')}</td><td>{p.status}</td><td><a className="text-xs text-brand-700 hover:underline" href={'/api/hrms/payslips/'+p.id+'/download'} target="_blank" rel="noreferrer">Download</a></td></tr>)}
            {payslips.length===0 && <tr><td colSpan={6} className="py-4 text-slate-500">No payslips yet.</td></tr>}
          </tbody></table></div>
        </div>
      </div>
    </div>
  );
}
