'use client';
import { useEffect, useState } from 'react';
import { VerticalCases } from '@/components/vertical-cases';

export default function Page() {
  const [tab, setTab] = useState<'cases'|'ops'>('ops');
  const [programs,setPrograms]=useState<any[]>([]); const [beneficiaries,setBeneficiaries]=useState<any[]>([]); const [volunteers,setVolunteers]=useState<any[]>([]); const [donations,setDonations]=useState<any[]>([]); const [people,setPeople]=useState<any[]>([]);
  const [msg,setMsg]=useState(''); const [err,setErr]=useState('');
  const [pForm,setPForm]=useState({name:'',description:''});
  const [bForm,setBForm]=useState({personId:'',category:'',needsSummary:''});
  const [vForm,setVForm]=useState({personId:'',skills:'',availability:''});
  const [dForm,setDForm]=useState({donorName:'',amount:'',mode:'CASH',programId:'',notes:''});
  async function load(){ const [p,b,v,d,pe]=await Promise.all([fetch('/api/foundation/programs').then(r=>r.json()).catch(()=>({})),fetch('/api/foundation/beneficiaries').then(r=>r.json()).catch(()=>({})),fetch('/api/foundation/volunteers').then(r=>r.json()).catch(()=>({})),fetch('/api/foundation/donations').then(r=>r.json()).catch(()=>({})),fetch('/api/people').then(r=>r.json()).catch(()=>({}))]); setPrograms(p.programs||[]); setBeneficiaries(b.beneficiaries||[]); setVolunteers(v.volunteers||[]); setDonations(d.donations||[]); setPeople(pe.people||[]); }
  useEffect(()=>{load();},[]);
  async function post(url:string, body:any, okMsg:string){ setErr(''); setMsg(''); const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); const d=await res.json(); if(!res.ok){setErr(d.error||'Failed'); return false;} setMsg(okMsg); await load(); return true; }
  return <div className="space-y-6">
    <div className="flex items-center justify-between"><div><h1 className="text-2xl font-bold">Dreamz Foundation</h1><p className="text-sm text-slate-500">Programs, beneficiaries, volunteers, activities/donations and case tracking (configurable).</p></div>
      <div className="flex gap-2"><button className={tab==='ops'?'btn-primary':'btn-secondary'} onClick={()=>setTab('ops')}>Operations</button><button className={tab==='cases'?'btn-primary':'btn-secondary'} onClick={()=>setTab('cases')}>Cases</button></div></div>
    {err && <div className="text-sm text-red-600 bg-red-50 border rounded p-2">{err}</div>}
    {msg && <div className="text-sm text-green-700 bg-green-50 border rounded p-2">{msg}</div>}
    {tab==='cases' ? <VerticalCases vertical="FOUNDATION" title="Foundation Cases" description="Case pipeline for foundation service requests." /> : <>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5"><h2 className="font-semibold mb-3">Programs</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/foundation/programs',pForm,'Program created')) setPForm({name:'',description:''});}}>
            <input className="input col-span-2" placeholder="Program name" value={pForm.name} onChange={e=>setPForm({...pForm,name:e.target.value})} required />
            <input className="input col-span-2" placeholder="Description" value={pForm.description} onChange={e=>setPForm({...pForm,description:e.target.value})} />
            <button className="btn-primary col-span-2">Add program</button>
          </form>
          <div className="space-y-2">{programs.map((p:any)=><div key={p.id} className="border rounded p-2 text-sm"><div className="font-medium">{p.name}</div><div className="text-xs text-slate-500">{p.status} • activities {p._count?.activities||0} • donations {p._count?.donations||0}</div></div>)}{programs.length===0 && <div className="text-sm text-slate-500">No programs yet.</div>}</div>
        </div>
        <div className="card p-5"><h2 className="font-semibold mb-3">Donations</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/foundation/donations',{...dForm,amount:Number(dForm.amount)},'Donation recorded')) setDForm({donorName:'',amount:'',mode:'CASH',programId:'',notes:''});}}>
            <input className="input" placeholder="Donor name" value={dForm.donorName} onChange={e=>setDForm({...dForm,donorName:e.target.value})} required />
            <input className="input" type="number" placeholder="Amount" value={dForm.amount} onChange={e=>setDForm({...dForm,amount:e.target.value})} required />
            <select className="input" value={dForm.mode} onChange={e=>setDForm({...dForm,mode:e.target.value})}>{['CASH','BANK','ONLINE','CHEQUE','OTHER'].map(m=><option key={m}>{m}</option>)}</select>
            <select className="input" value={dForm.programId} onChange={e=>setDForm({...dForm,programId:e.target.value})}><option value="">Program (optional)</option>{programs.map((p:any)=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <button className="btn-primary col-span-2">Record donation</button>
          </form>
          <div className="space-y-2">{donations.map((d:any)=><div key={d.id} className="border rounded p-2 text-sm flex justify-between"><div><div className="font-medium">{d.donorName}</div><div className="text-xs text-slate-500">{d.program?.name||'General'} • {d.status}</div></div><div className="font-medium">₹{Number(d.amount).toLocaleString('en-IN')}</div></div>)}{donations.length===0 && <div className="text-sm text-slate-500">No donations yet.</div>}</div>
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5"><h2 className="font-semibold mb-3">Beneficiaries</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/foundation/beneficiaries',bForm,'Beneficiary added')) setBForm({personId:'',category:'',needsSummary:''});}}>
            <select className="input col-span-2" value={bForm.personId} onChange={e=>setBForm({...bForm,personId:e.target.value})} required><option value="">Select person</option>{people.map((p:any)=><option key={p.id} value={p.id}>{p.firstName} {p.lastName||''}</option>)}</select>
            <input className="input" placeholder="Category" value={bForm.category} onChange={e=>setBForm({...bForm,category:e.target.value})} />
            <input className="input" placeholder="Needs summary" value={bForm.needsSummary} onChange={e=>setBForm({...bForm,needsSummary:e.target.value})} />
            <button className="btn-primary col-span-2">Add beneficiary</button>
          </form>
          <div className="space-y-2">{beneficiaries.map((b:any)=><div key={b.id} className="border rounded p-2 text-sm"><div className="font-medium">{b.person?.firstName} {b.person?.lastName||''}</div><div className="text-xs text-slate-500">{b.category||'-'} • {b.status}</div></div>)}{beneficiaries.length===0 && <div className="text-sm text-slate-500">No beneficiaries yet.</div>}</div>
        </div>
        <div className="card p-5"><h2 className="font-semibold mb-3">Volunteers</h2>
          <form className="grid grid-cols-2 gap-3 mb-4" onSubmit={async e=>{e.preventDefault(); if(await post('/api/foundation/volunteers',vForm,'Volunteer added')) setVForm({personId:'',skills:'',availability:''});}}>
            <select className="input col-span-2" value={vForm.personId} onChange={e=>setVForm({...vForm,personId:e.target.value})} required><option value="">Select person</option>{people.map((p:any)=><option key={p.id} value={p.id}>{p.firstName} {p.lastName||''}</option>)}</select>
            <input className="input" placeholder="Skills" value={vForm.skills} onChange={e=>setVForm({...vForm,skills:e.target.value})} />
            <input className="input" placeholder="Availability" value={vForm.availability} onChange={e=>setVForm({...vForm,availability:e.target.value})} />
            <button className="btn-primary col-span-2">Add volunteer</button>
          </form>
          <div className="space-y-2">{volunteers.map((v:any)=><div key={v.id} className="border rounded p-2 text-sm"><div className="font-medium">{v.person?.firstName} {v.person?.lastName||''}</div><div className="text-xs text-slate-500">{v.skills||'-'} • {v.availability||'-'}</div></div>)}{volunteers.length===0 && <div className="text-sm text-slate-500">No volunteers yet.</div>}</div>
        </div>
      </div>
    </>}
  </div>;
}
