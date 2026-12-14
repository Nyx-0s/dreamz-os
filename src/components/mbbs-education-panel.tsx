'use client';
import { useEffect, useState } from 'react';

export function MbbsEducationPanel({ caseId, vertical }: { caseId: string; vertical: 'MBBS' | 'EDUCATION' }) {
  const base = vertical === 'MBBS' ? '/api/mbbs/cases' : '/api/education/cases';
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState<any>({ preferredCountry:'', preferredUniversity:'', preferredCourse:'', intake:'', budgetRange:'', visaStatus:'', enrollmentStatus:'', counselingNotes:'' });
  const [pref, setPref] = useState({ country:'', university:'', course:'', priority:'1' });
  const [app, setApp] = useState({ university:'', course:'', intake:'', status:'APPLIED' });
  const [offer, setOffer] = useState({ applicationId:'', type:'CONDITIONAL', status:'ISSUED', notes:'' });
  const [milestone, setMilestone] = useState({ name:'', dueDate:'', notes:'' });
  const [check, setCheck] = useState({ title:'', notes:'' });

  async function load() {
    const res = await fetch(`${base}/${caseId}`);
    const d = await res.json();
    if (!res.ok) { setErr(d.error || 'Failed'); return; }
    setData(d.case);
    const v = vertical === 'MBBS' ? d.case?.mbbs : d.case?.education;
    if (v) setForm((f:any)=>({ ...f, ...Object.fromEntries(Object.keys(f).map(k=>[k, v[k] ?? ''])) }));
  }
  useEffect(()=>{ load(); }, [caseId, vertical]);

  async function post(url:string, body:any) { setErr(''); const r = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await r.json(); if(!r.ok){setErr(d.error||'Failed'); return false;} await load(); return true; }
  async function patch(url:string, body:any) { setErr(''); const r = await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await r.json(); if(!r.ok){setErr(d.error||'Failed'); return false;} await load(); return true; }

  const v = vertical === 'MBBS' ? data?.mbbs : data?.education;
  const apps = v?.applications || [];
  const prefs = v?.preferences || [];

  return (
    <div className="space-y-6">
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div className="card p-5">
        <h2 className="font-semibold mb-3">{vertical} details</h2>
        <form className="grid grid-cols-1 md:grid-cols-4 gap-3" onSubmit={async e=>{e.preventDefault(); await patch(`${base}/${caseId}`, form);}}>
          <input className="input" placeholder="Preferred country" value={form.preferredCountry} onChange={e=>setForm({...form,preferredCountry:e.target.value})} />
          {vertical==='MBBS' ? <input className="input" placeholder="Preferred university" value={form.preferredUniversity} onChange={e=>setForm({...form,preferredUniversity:e.target.value})} /> : <input className="input" placeholder="Preferred course" value={form.preferredCourse} onChange={e=>setForm({...form,preferredCourse:e.target.value})} />}
          <input className="input" placeholder="Intake" value={form.intake} onChange={e=>setForm({...form,intake:e.target.value})} />
          <input className="input" placeholder="Enrollment status" value={form.enrollmentStatus} onChange={e=>setForm({...form,enrollmentStatus:e.target.value})} />
          {vertical==='MBBS' && <><input className="input" placeholder="Budget range" value={form.budgetRange} onChange={e=>setForm({...form,budgetRange:e.target.value})} /><input className="input" placeholder="Visa status" value={form.visaStatus} onChange={e=>setForm({...form,visaStatus:e.target.value})} /></>}
          {vertical==='EDUCATION' && <input className="input md:col-span-2" placeholder="Counselling notes" value={form.counselingNotes} onChange={e=>setForm({...form,counselingNotes:e.target.value})} />}
          <div className="md:col-span-4"><button className="btn-primary" type="submit">Save details</button></div>
        </form>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Country / university preferences</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post(`${base}/${caseId}/preferences`, {...pref, priority:Number(pref.priority||1)})) setPref({country:'',university:'',course:'',priority:'1'});}}>
            <input className="input" placeholder="Country" value={pref.country} onChange={e=>setPref({...pref,country:e.target.value})} />
            <input className="input" placeholder="University" value={pref.university} onChange={e=>setPref({...pref,university:e.target.value})} />
            <input className="input" placeholder="Course" value={pref.course} onChange={e=>setPref({...pref,course:e.target.value})} />
            <input className="input" placeholder="Priority" type="number" value={pref.priority} onChange={e=>setPref({...pref,priority:e.target.value})} />
            <button className="btn-primary col-span-2" type="submit">Add preference</button>
          </form>
          <div className="space-y-2">{prefs.map((p:any)=><div key={p.id} className="text-sm border rounded p-2">{p.priority}. {p.country || '-'} / {p.university || '-'} / {p.course || '-'}</div>)}{prefs.length===0 && <div className="text-sm text-slate-500">No preferences yet.</div>}</div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">University applications & offer letters</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post(`${base}/${caseId}/applications`, app)) setApp({university:'',course:'',intake:'',status:'APPLIED'});}}>
            <input className="input" placeholder="University" value={app.university} onChange={e=>setApp({...app,university:e.target.value})} required />
            <input className="input" placeholder="Course" value={app.course} onChange={e=>setApp({...app,course:e.target.value})} />
            <input className="input" placeholder="Intake" value={app.intake} onChange={e=>setApp({...app,intake:e.target.value})} />
            <input className="input" placeholder="Status" value={app.status} onChange={e=>setApp({...app,status:e.target.value})} />
            <button className="btn-primary col-span-2" type="submit">Add application</button>
          </form>
          <div className="space-y-3">{apps.map((a:any)=>(<div key={a.id} className="border rounded p-3 text-sm"><div className="font-medium">{a.university} — {a.status || 'N/A'}</div><div className="text-xs text-slate-500">{a.course || ''} {a.intake || ''}</div><div className="mt-2 space-y-1">{(a.offerLetters||[]).map((o:any)=><div key={o.id} className="text-xs bg-green-50 border border-green-100 rounded px-2 py-1">Offer: {o.type || 'Offer'} / {o.status || 'N/A'}</div>)}</div>
            <div className="mt-2 flex gap-2"><select className="input py-1 text-xs" value={offer.applicationId===a.id?offer.type:'CONDITIONAL'} onChange={e=>setOffer({...offer,applicationId:a.id,type:e.target.value})}><option>CONDITIONAL</option><option>UNCONDITIONAL</option></select><button className="btn-secondary text-xs" onClick={()=>post(`${vertical==='MBBS' ? '/api/mbbs' : '/api/education'}/applications/${a.id}/offers`, { type: offer.applicationId===a.id?offer.type:'CONDITIONAL', status:'ISSUED' })}>Add offer</button></div>
          </div>))}{apps.length===0 && <div className="text-sm text-slate-500">No applications yet.</div>}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Admission / visa / enrollment milestones</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post(`/api/cases/${caseId}/milestones`, {...milestone, dueDate: milestone.dueDate||undefined})) setMilestone({name:'',dueDate:'',notes:''});}}>
            <input className="input" placeholder="Milestone name" value={milestone.name} onChange={e=>setMilestone({...milestone,name:e.target.value})} required />
            <input className="input" type="date" value={milestone.dueDate} onChange={e=>setMilestone({...milestone,dueDate:e.target.value})} />
            <button className="btn-primary col-span-2" type="submit">Add milestone</button>
          </form>
          <div className="space-y-2">{(data?.milestones||[]).map((m:any)=><div key={m.id} className="text-sm border rounded p-2 flex justify-between gap-2"><div><div className="font-medium">{m.name}</div><div className="text-xs text-slate-500">{m.status} {m.dueDate?`• due ${new Date(m.dueDate).toLocaleDateString()}`:''}</div></div></div>)}{(data?.milestones||[]).length===0 && <div className="text-sm text-slate-500">No milestones yet.</div>}</div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Document checklist</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post(`/api/cases/${caseId}/checklist`, check)) setCheck({title:'',notes:''});}}>
            <input className="input col-span-2" placeholder="Document name" value={check.title} onChange={e=>setCheck({...check,title:e.target.value})} required />
            <button className="btn-primary col-span-2" type="submit">Add checklist item</button>
          </form>
          <div className="space-y-2">{(data?.checklistItems||[]).map((d:any)=><div key={d.id} className="text-sm border rounded p-2 flex justify-between gap-2"><div><div className="font-medium">{d.title}</div><div className="text-xs text-slate-500">{d.status}</div></div></div>)}{(data?.checklistItems||[]).length===0 && <div className="text-sm text-slate-500">No checklist items yet.</div>}</div>
        </div>
      </div>
    </div>
  );
}
