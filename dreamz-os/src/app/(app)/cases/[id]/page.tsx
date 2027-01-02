'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { MbbsEducationPanel } from '@/components/mbbs-education-panel';

export default function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [c, setC] = useState<any>(null);
  const [imm, setImm] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState({ type: 'NOTE', subject: '', content: '' });
  const [task, setTask] = useState({ title: '', dueAt: '', priority: 'MEDIUM' });
  const [immForm, setImmForm] = useState({ country:'', visaCategory:'', purpose:'', eligibilityStatus:'', eligibilityNotes:'', applicationStatus:'', decisionStatus:'', decisionDate:'' });
  const [assessment, setAssessment] = useState({ result:'', score:'', notes:'' });
  const [appForm, setAppForm] = useState({ applicationNo:'', country:'', visaCategory:'', status:'DRAFT', notes:'' });
  const [milestone, setMilestone] = useState({ name:'', dueDate:'', notes:'' });
  const [checkItem, setCheckItem] = useState({ title:'', notes:'' });
  const [appt, setAppt] = useState({ title:'', type:'COUNSELLING', startsAt:'', location:'', notes:'' });
  const [users, setUsers] = useState<any[]>([]);
  const [canAssign, setCanAssign] = useState(false);

  async function load() {
    setLoading(true);
    const res = await fetch(`/api/cases/${id}`);
    const data = await res.json();
    if (!res.ok) setError(data.error || 'Failed to load');
    else setC(data.case);
    setLoading(false);
  }
  async function loadImm() {
    const res = await fetch(`/api/immigration/cases/${id}`);
    const data = await res.json();
    if (res.ok) {
      setImm(data.case);
      const im = data.case?.immigration || {};
      setImmForm({ country: im.country||'', visaCategory: im.visaCategory||'', purpose: im.purpose||'', eligibilityStatus: im.eligibilityStatus||'', eligibilityNotes: im.eligibilityNotes||'', applicationStatus: im.applicationStatus||'', decisionStatus: im.decisionStatus||'', decisionDate: im.decisionDate ? String(im.decisionDate).slice(0,10) : '' });
    }
  }
  useEffect(() => { load(); fetch('/api/users/options').then(r=>r.ok?r.json():null).then(d=>{ if(d){ setUsers(d.users||[]); setCanAssign(!!d.canAssign); } }).catch(()=>{}); }, [id]);
  useEffect(() => { if (c?.vertical === 'IMMIGRATION') loadImm(); }, [c?.vertical, id]);

  async function post(url: string, body: any, reload?: () => void) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Failed'); return false; }
    setError('');
    reload ? reload() : load();
    return true;
  }
  async function patch(url: string, body: any, reload?: () => void) {
    const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Failed'); return false; }
    setError('');
    reload ? reload() : load();
    return true;
  }

  async function moveStage(toStageId: string) { if (!toStageId) return; const reason = prompt('Reason for stage change (optional):') || undefined; await post(`/api/cases/${id}/stage`, { toStageId, reason }); }
  async function addInteraction(e: React.FormEvent) { e.preventDefault(); if (await post('/api/interactions', { caseId: id, ...note })) { setNote({ type: 'NOTE', subject: '', content: '' }); load(); if(c?.vertical==='IMMIGRATION') loadImm(); } }
  async function addTask(e: React.FormEvent) { e.preventDefault(); if (await post('/api/tasks', { caseId: id, title: task.title, dueAt: task.dueAt || undefined, priority: task.priority })) { setTask({ title: '', dueAt: '', priority: 'MEDIUM' }); load(); if(c?.vertical==='IMMIGRATION') loadImm(); } }
  async function markTaskDone(taskId: string) { await patch(`/api/tasks/${taskId}`, { status: 'DONE' }); load(); if(c?.vertical==='IMMIGRATION') loadImm(); }

  async function saveImm(e: React.FormEvent) { e.preventDefault(); await patch(`/api/immigration/cases/${id}`, { ...immForm, decisionDate: immForm.decisionDate || null }, loadImm); }
  async function addAssessment(e: React.FormEvent) { e.preventDefault(); if (await post(`/api/immigration/cases/${id}/assessments`, { ...assessment, score: assessment.score ? Number(assessment.score) : undefined }, loadImm)) setAssessment({ result:'', score:'', notes:'' }); }
  async function addApplication(e: React.FormEvent) { e.preventDefault(); if (await post(`/api/immigration/cases/${id}/applications`, appForm, loadImm)) setAppForm({ applicationNo:'', country:'', visaCategory:'', status:'DRAFT', notes:'' }); }
  async function addMilestone(e: React.FormEvent) { e.preventDefault(); if (await post(`/api/immigration/cases/${id}/milestones`, { ...milestone, dueDate: milestone.dueDate || undefined }, loadImm)) setMilestone({ name:'', dueDate:'', notes:'' }); }
  async function addChecklist(e: React.FormEvent) { e.preventDefault(); if (await post(`/api/immigration/cases/${id}/checklist`, checkItem, loadImm)) setCheckItem({ title:'', notes:'' }); }
  async function setChecklistStatus(itemId: string, status: string) { await patch(`/api/immigration/checklist/${itemId}`, { status }, loadImm); }
  async function setMilestoneStatus(itemId: string, status: string) { await patch(`/api/immigration/milestones/${itemId}`, { status }, loadImm); }
  async function addAppointment(e: React.FormEvent) { e.preventDefault(); if (await post('/api/appointments', { caseId: id, personId: c?.personId, ...appt }, loadImm)) setAppt({ title:'', type:'COUNSELLING', startsAt:'', location:'', notes:'' }); }

  if (loading) return <div className="text-sm text-slate-500">Loading...</div>;
  if (!c) return <div className="text-sm text-red-600">{error || 'Case not found'}</div>;

  const im = imm?.immigration;

  return (
    <div className="space-y-6">
      <div>
        <a href={`/${c.vertical.toLowerCase() === 'academy' ? 'academy' : c.vertical.toLowerCase()}`} className="text-sm text-brand-600 hover:underline">← Back to {c.vertical}</a>
        <h1 className="text-2xl font-bold mt-2">{c.title}</h1>
        <p className="text-sm text-slate-500">{c.vertical} • {c.status} • {c.person?.firstName} {c.person?.lastName || ''} • Owner: {canAssign ? (
          <select className="input inline-block w-auto py-0.5 px-2 text-xs align-baseline" aria-label="Case owner" value={c.owner?.id || ''} onChange={async (e) => { const okPatch = await patch(`/api/cases/${id}`, { ownerId: e.target.value || null }); if (!okPatch) setError('Could not reassign owner'); }}>
            <option value="">Unassigned</option>
            {users.map((u:any)=><option key={u.id} value={u.id}>{u.name}</option>)}
            {c.owner && !users.some((u:any)=>u.id===c.owner.id) && <option value={c.owner.id}>{c.owner.name}</option>}
          </select>
        ) : (c.owner?.name || 'Unassigned')}</p>
      </div>
      {error && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{error}</div>}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="card p-5 space-y-3">
          <h2 className="font-semibold">Case details</h2>
          <div className="text-sm"><span className="text-slate-500">Pipeline:</span> {c.pipeline?.name}</div>
          <div className="text-sm"><span className="text-slate-500">Current stage:</span> {c.currentStage?.name || '-'}</div>
          <div className="text-sm"><span className="text-slate-500">Status:</span> {c.status}</div>
          <div className="text-sm"><span className="text-slate-500">Opened:</span> {new Date(c.openedAt).toLocaleString()}</div>
          <div className="text-sm"><span className="text-slate-500">Notes:</span> {c.notes || '-'}</div>
          <div className="pt-2 border-t">
            <label className="label">Move to stage</label>
            <select className="input" defaultValue="" onChange={e=>{ if(e.target.value) moveStage(e.target.value); e.target.value=''; }}>
              <option value="">Select stage...</option>
              {(c.pipeline?.stages || []).map((s:any) => <option key={s.id} value={s.id}>{s.order}. {s.name}</option>)}
            </select>
          </div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Add interaction / note</h2>
          <form onSubmit={addInteraction} className="space-y-3">
            <select className="input" value={note.type} onChange={e=>setNote({...note, type:e.target.value})}>{['NOTE','CALL','WHATSAPP','EMAIL','MEETING'].map(t=><option key={t} value={t}>{t}</option>)}</select>
            <input className="input" placeholder="Subject" value={note.subject} onChange={e=>setNote({...note, subject:e.target.value})} />
            <textarea className="input min-h-24" placeholder="Details" value={note.content} onChange={e=>setNote({...note, content:e.target.value})} />
            <button className="btn-primary" type="submit">Add</button>
          </form>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Add task / follow-up</h2>
          <form onSubmit={addTask} className="space-y-3">
            <input className="input" placeholder="Task title" value={task.title} onChange={e=>setTask({...task, title:e.target.value})} required />
            <input className="input" type="datetime-local" value={task.dueAt} onChange={e=>setTask({...task, dueAt:e.target.value})} />
            <select className="input" value={task.priority} onChange={e=>setTask({...task, priority:e.target.value})}>{['LOW','MEDIUM','HIGH'].map(p=><option key={p} value={p}>{p}</option>)}</select>
            <button className="btn-primary" type="submit">Create task</button>
          </form>
        </div>
      </div>

      {(c.vertical === 'MBBS' || c.vertical === 'EDUCATION') && <MbbsEducationPanel caseId={id} vertical={c.vertical} />}

      {c.vertical === 'IMMIGRATION' && (
        <div className="space-y-6">
          <div className="card p-5">
            <h2 className="font-semibold mb-4">Immigration details (country / visa / eligibility / outcome)</h2>
            <form onSubmit={saveImm} className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div><label className="label">Country</label><input className="input" value={immForm.country} onChange={e=>setImmForm({...immForm,country:e.target.value})} /></div>
              <div><label className="label">Visa category</label><input className="input" value={immForm.visaCategory} onChange={e=>setImmForm({...immForm,visaCategory:e.target.value})} /></div>
              <div><label className="label">Purpose</label><input className="input" value={immForm.purpose} onChange={e=>setImmForm({...immForm,purpose:e.target.value})} /></div>
              <div><label className="label">Eligibility status</label><input className="input" value={immForm.eligibilityStatus} onChange={e=>setImmForm({...immForm,eligibilityStatus:e.target.value})} placeholder="PENDING/ELIGIBLE/NOT_ELIGIBLE" /></div>
              <div className="md:col-span-2"><label className="label">Eligibility notes</label><input className="input" value={immForm.eligibilityNotes} onChange={e=>setImmForm({...immForm,eligibilityNotes:e.target.value})} /></div>
              <div><label className="label">Application status</label><input className="input" value={immForm.applicationStatus} onChange={e=>setImmForm({...immForm,applicationStatus:e.target.value})} /></div>
              <div><label className="label">Decision / outcome</label><input className="input" value={immForm.decisionStatus} onChange={e=>setImmForm({...immForm,decisionStatus:e.target.value})} placeholder="APPROVED/REFUSED/WITHDRAWN/PENDING" /></div>
              <div><label className="label">Decision date</label><input className="input" type="date" value={immForm.decisionDate} onChange={e=>setImmForm({...immForm,decisionDate:e.target.value})} /></div>
              <div className="md:col-span-4"><button className="btn-primary" type="submit">Save immigration details</button></div>
            </form>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="card p-5">
              <h2 className="font-semibold mb-3">Eligibility assessments</h2>
              <form onSubmit={addAssessment} className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                <input className="input" placeholder="Result" value={assessment.result} onChange={e=>setAssessment({...assessment,result:e.target.value})} />
                <input className="input" placeholder="Score" type="number" value={assessment.score} onChange={e=>setAssessment({...assessment,score:e.target.value})} />
                <button className="btn-primary" type="submit">Add assessment</button>
                <input className="input md:col-span-3" placeholder="Notes" value={assessment.notes} onChange={e=>setAssessment({...assessment,notes:e.target.value})} />
              </form>
              <div className="space-y-2">{(im?.assessments||[]).map((a:any)=>(<div key={a.id} className="border rounded p-3 text-sm"><div className="font-medium">{a.result || 'Assessment'} {a.score != null ? `(${a.score})` : ''}</div><div className="text-xs text-slate-500">{new Date(a.assessedAt).toLocaleString()}</div><div>{a.notes || ''}</div></div>))}{(im?.assessments||[]).length===0 && <div className="text-sm text-slate-500">No assessments yet.</div>}</div>
            </div>

            <div className="card p-5">
              <h2 className="font-semibold mb-3">Visa applications</h2>
              <form onSubmit={addApplication} className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                <input className="input" placeholder="Application no." value={appForm.applicationNo} onChange={e=>setAppForm({...appForm,applicationNo:e.target.value})} />
                <input className="input" placeholder="Status" value={appForm.status} onChange={e=>setAppForm({...appForm,status:e.target.value})} />
                <input className="input" placeholder="Country" value={appForm.country} onChange={e=>setAppForm({...appForm,country:e.target.value})} />
                <input className="input" placeholder="Visa category" value={appForm.visaCategory} onChange={e=>setAppForm({...appForm,visaCategory:e.target.value})} />
                <input className="input md:col-span-2" placeholder="Notes" value={appForm.notes} onChange={e=>setAppForm({...appForm,notes:e.target.value})} />
                <button className="btn-primary md:col-span-2" type="submit">Add application</button>
              </form>
              <div className="space-y-2">{(im?.applications||[]).map((a:any)=>(<div key={a.id} className="border rounded p-3 text-sm"><div className="font-medium">{a.applicationNo || 'Application'} — {a.status || 'N/A'}</div><div className="text-xs text-slate-500">{a.country || ''} {a.visaCategory || ''}</div><div>{a.notes || ''}</div></div>))}{(im?.applications||[]).length===0 && <div className="text-sm text-slate-500">No applications yet.</div>}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="card p-5">
              <h2 className="font-semibold mb-3">Processing milestones</h2>
              <form onSubmit={addMilestone} className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                <input className="input md:col-span-2" placeholder="Milestone name" value={milestone.name} onChange={e=>setMilestone({...milestone,name:e.target.value})} required />
                <input className="input" type="date" value={milestone.dueDate} onChange={e=>setMilestone({...milestone,dueDate:e.target.value})} />
                <input className="input md:col-span-2" placeholder="Notes" value={milestone.notes} onChange={e=>setMilestone({...milestone,notes:e.target.value})} />
                <button className="btn-primary" type="submit">Add milestone</button>
              </form>
              <div className="space-y-2">{(imm?.milestones||[]).map((m:any)=>(<div key={m.id} className="border rounded p-3 text-sm flex items-start justify-between gap-3"><div><div className="font-medium">{m.name}</div><div className="text-xs text-slate-500">{m.status} {m.dueDate ? `• due ${new Date(m.dueDate).toLocaleDateString()}` : ''}</div></div>{m.status!=='COMPLETED' && <button className="btn-secondary text-xs" onClick={()=>setMilestoneStatus(m.id,'COMPLETED')}>Complete</button>}</div>))}{(imm?.milestones||[]).length===0 && <div className="text-sm text-slate-500">No milestones yet.</div>}</div>
            </div>

            <div className="card p-5">
              <h2 className="font-semibold mb-3">Document checklist</h2>
              <form onSubmit={addChecklist} className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                <input className="input md:col-span-2" placeholder="Document name (e.g. Passport)" value={checkItem.title} onChange={e=>setCheckItem({...checkItem,title:e.target.value})} required />
                <button className="btn-primary" type="submit">Add item</button>
                <input className="input md:col-span-3" placeholder="Notes" value={checkItem.notes} onChange={e=>setCheckItem({...checkItem,notes:e.target.value})} />
              </form>
              <div className="space-y-2">{(imm?.checklistItems||[]).map((d:any)=>(<div key={d.id} className="border rounded p-3 text-sm flex items-start justify-between gap-3"><div><div className="font-medium">{d.title}</div><div className="text-xs text-slate-500">{d.status}{d.required ? ' • required' : ''}</div></div><div className="flex gap-2">{d.status!=='RECEIVED' && <button className="btn-secondary text-xs" onClick={()=>setChecklistStatus(d.id,'RECEIVED')}>Received</button>}{d.status!=='VERIFIED' && <button className="btn-secondary text-xs" onClick={()=>setChecklistStatus(d.id,'VERIFIED')}>Verify</button>}</div></div>))}{(imm?.checklistItems||[]).length===0 && <div className="text-sm text-slate-500">No checklist items yet.</div>}</div>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="font-semibold mb-3">Appointments</h2>
            <form onSubmit={addAppointment} className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4">
              <input className="input" placeholder="Title" value={appt.title} onChange={e=>setAppt({...appt,title:e.target.value})} required />
              <select className="input" value={appt.type} onChange={e=>setAppt({...appt,type:e.target.value})}>{['COUNSELLING','BIOMETRICS','INTERVIEW','DOCUMENT_SUBMISSION','OTHER'].map(t=><option key={t} value={t}>{t}</option>)}</select>
              <input className="input" type="datetime-local" value={appt.startsAt} onChange={e=>setAppt({...appt,startsAt:e.target.value})} required />
              <input className="input" placeholder="Location" value={appt.location} onChange={e=>setAppt({...appt,location:e.target.value})} />
              <button className="btn-primary" type="submit">Add appointment</button>
            </form>
            <div className="space-y-2">{(imm?.appointments||[]).map((a:any)=>(<div key={a.id} className="border rounded p-3 text-sm"><div className="font-medium">{a.title} ({a.type || 'Appointment'})</div><div className="text-xs text-slate-500">{new Date(a.startsAt).toLocaleString()} {a.location ? `• ${a.location}` : ''}</div>{a.notes && <div>{a.notes}</div>}</div>))}{(imm?.appointments||[]).length===0 && <div className="text-sm text-slate-500">No appointments yet.</div>}</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Stage history (audit trail)</h2>
          <div className="space-y-2">{(c.stageHistory || []).map((h:any) => (<div key={h.id} className="border border-slate-200 rounded p-3 text-sm"><div className="font-medium">{h.fromStage?.name || 'Start'} → {h.toStage?.name}</div><div className="text-xs text-slate-500">{new Date(h.createdAt).toLocaleString()}{h.reason ? ` • ${h.reason}` : ''}</div></div>))}{(c.stageHistory || []).length === 0 && <div className="text-sm text-slate-500">No stage history yet.</div>}</div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Tasks</h2>
          <div className="space-y-2">{(c.tasks || []).map((t:any) => (<div key={t.id} className="border border-slate-200 rounded p-3 flex items-start justify-between gap-3"><div><div className="font-medium text-sm">{t.title}</div><div className="text-xs text-slate-500">{t.status} {t.dueAt ? `• due ${new Date(t.dueAt).toLocaleString()}` : ''}</div></div>{t.status !== 'DONE' && <button className="btn-secondary text-xs" onClick={()=>markTaskDone(t.id)}>Done</button>}</div>))}{(c.tasks || []).length === 0 && <div className="text-sm text-slate-500">No tasks yet.</div>}</div>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Interactions</h2>
        <div className="space-y-2">{(c.interactions || []).map((i:any) => (<div key={i.id} className="border border-slate-200 rounded p-3"><div className="text-sm font-medium">{i.type} {i.subject ? `— ${i.subject}` : ''}</div><div className="text-xs text-slate-500">{new Date(i.occurredAt).toLocaleString()}</div>{i.content && <div className="text-sm mt-1 whitespace-pre-wrap">{i.content}</div>}</div>))}{(c.interactions || []).length === 0 && <div className="text-sm text-slate-500">No interactions yet.</div>}</div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Complete activity timeline</h2>
        <div className="space-y-2">
          {[
            ...(c.interactions||[]).map((i:any)=>({at:i.occurredAt, kind:'Interaction', title:`${i.type}${i.subject? ' - '+i.subject:''}`, detail:i.content||''})),
            ...(c.tasks||[]).map((t:any)=>({at:t.createdAt, kind:'Task', title:`${t.title} (${t.status})`, detail:t.dueAt ? `Due ${new Date(t.dueAt).toLocaleString()}` : ''})),
            ...(c.stageHistory||[]).map((h:any)=>({at:h.createdAt, kind:'Stage', title:`${h.fromStage?.name || 'Start'} -> ${h.toStage?.name || ''}`, detail:h.reason||''})),
            ...(c.appointments||[]).map((a:any)=>({at:a.startsAt, kind:'Appointment', title:a.title, detail:a.location||a.type||''})),
          ].sort((a:any,b:any)=>new Date(b.at).getTime()-new Date(a.at).getTime()).map((e:any, idx:number)=>(
            <div key={idx} className="border border-slate-200 rounded p-3">
              <div className="flex items-center justify-between gap-2"><div className="text-sm font-medium"><span className="text-xs px-2 py-0.5 rounded bg-slate-100 mr-2">{e.kind}</span>{e.title}</div><div className="text-xs text-slate-500">{new Date(e.at).toLocaleString()}</div></div>
              {e.detail && <div className="text-sm text-slate-600 mt-1 whitespace-pre-wrap">{e.detail}</div>}
            </div>
          ))}
          {((c.interactions||[]).length + (c.tasks||[]).length + (c.stageHistory||[]).length + (c.appointments||[]).length) === 0 && <div className="text-sm text-slate-500">No activity yet.</div>}
        </div>
      </div>
    </div>
  );
}
