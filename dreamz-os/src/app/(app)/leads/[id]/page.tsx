'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

type Lead = any;

export default function LeadDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [lead, setLead] = useState<Lead>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [note, setNote] = useState({ type: 'CALL', subject: '', content: '' });
  const [task, setTask] = useState({ title: '', dueAt: '', priority: 'MEDIUM' });
  const [followUp, setFollowUp] = useState('');

  async function load() {
    setLoading(true);
    const res = await fetch(`/api/leads/${id}`);
    const data = await res.json();
    if (!res.ok) setError(data.error || 'Failed to load');
    else setLead(data.lead);
    setLoading(false);
  }
  useEffect(() => { load(); }, [id]);

  async function addInteraction(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: id, ...note }) });
    if (!res.ok) { const d = await res.json(); setError(d.error || 'Failed'); return; }
    setNote({ type: 'CALL', subject: '', content: '' }); load();
  }
  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: id, title: task.title, dueAt: task.dueAt || undefined, priority: task.priority }) });
    if (!res.ok) { const d = await res.json(); setError(d.error || 'Failed'); return; }
    setTask({ title: '', dueAt: '', priority: 'MEDIUM' }); load();
  }
  async function saveFollowUp() {
    const res = await fetch(`/api/leads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nextFollowUpAt: followUp || null }) });
    if (!res.ok) { const d = await res.json(); setError(d.error || 'Failed'); return; }
    setFollowUp(''); load();
  }
  async function markTaskDone(taskId: string) {
    await fetch(`/api/tasks/${taskId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'DONE' }) });
    load();
  }

  async function convertLead() {
    if (!confirm('Convert this lead into a case?')) return;
    const res = await fetch(`/api/leads/${id}/convert`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Conversion failed'); return; }
    await load();
    alert(`Case created: ${data.case?.title || data.case?.id}`);
  }

  if (loading) return <div className="text-sm text-slate-500">Loading...</div>;
  if (!lead) return <div className="text-sm text-red-600">{error || 'Lead not found'}</div>;

  return (
    <div className="space-y-6">
      <div>
        <a href="/leads" className="text-sm text-brand-600 hover:underline">← Back to leads</a>
        <h1 className="text-2xl font-bold mt-2">{lead.person.firstName} {lead.person.lastName || ''}</h1>
        <p className="text-sm text-slate-500">{lead.vertical} • {lead.status} • {lead.person.phone || 'no phone'} • {lead.person.email || 'no email'}</p>
        {lead.sheet && (
          <p className="text-xs text-slate-500 mt-1">
            Imported from the lead sheet <a className="text-brand-700 hover:underline" href="/sheets">{lead.sheet.name}</a> — all of its columns are kept in the lead&apos;s notes below.
          </p>
        )}
      </div>
      {error && <div className="text-sm text-red-600">{error}</div>}

      {(() => {
        const ai = (lead.aiCalls || [])[0];
        const hasResult = !!(lead.aiSummary || lead.aiRequirements || lead.aiIntent || (ai && ai.recordingUrl));
        return (
          <div className="card p-5 space-y-3" aria-label="AI qualification call">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-semibold">AI qualification call</h2>
              {lead.aiQualified ? <span className="badge badge-success">AI qualified</span> : lead.aiUpdatedAt ? <span className="badge badge-muted">Not qualified by AI</span> : null}
              {lead.aiCallStatus && <span className={`badge ${lead.aiCallStatus === 'COMPLETED' ? 'badge-info' : lead.aiCallStatus === 'FAILED' ? 'badge-danger' : lead.aiCallStatus === 'NOT_CONFIGURED' ? 'badge-warn' : 'badge-info'}`}>Call: {String(lead.aiCallStatus).replace('_', ' ').toLowerCase()}</span>}
            </div>
            {lead.aiCallStatus === 'NOT_CONFIGURED' && <p className="text-sm text-amber-800">An AI call was requested for this lead, but the AI-calling provider is not connected yet (AI_CALL_PROVIDER_URL / AI_CALL_API_KEY missing on the server). No call was made.</p>}
            {lead.aiCallStatus === 'DISPATCHED' && <p className="text-sm text-slate-600">The AI qualification call has been requested. Its summary, requirements, intent, recording and qualified result will appear here when the provider reports back.</p>}
            {lead.aiCallStatus === 'FAILED' && <p className="text-sm text-red-700">The AI call could not be completed{ai?.error ? `: ${ai.error}` : '.'}</p>}
            {hasResult ? (
              <>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <div><span className="text-slate-500">Intent:</span> <span className="font-medium">{lead.aiIntent || '—'}</span></div>
                  <div><span className="text-slate-500">Score:</span> <span className="font-medium">{lead.score != null ? `${lead.score}/100` : '—'}</span></div>
                </div>
                {lead.aiSummary && <div className="text-sm"><div className="text-slate-500 text-xs uppercase tracking-[0.12em] mb-1">AI summary / remark</div><div className="whitespace-pre-wrap">{lead.aiSummary}</div></div>}
                {lead.aiRequirements && <div className="text-sm"><div className="text-slate-500 text-xs uppercase tracking-[0.12em] mb-1">Requirements understood</div><div className="whitespace-pre-wrap">{lead.aiRequirements}</div></div>}
                {ai?.recordingUrl ? <div className="text-sm"><a className="btn-secondary text-xs" href={ai.recordingUrl} target="_blank" rel="noopener noreferrer">▶ Play call recording</a>{ai.durationSeconds != null && <span className="text-xs text-slate-500 ml-2">({Math.floor(ai.durationSeconds / 60)}m {ai.durationSeconds % 60}s)</span>}</div> : null}
                {ai?.transcript && <details className="text-sm"><summary className="cursor-pointer text-slate-600">Call transcript</summary><div className="whitespace-pre-wrap text-xs text-slate-600 mt-2 max-h-64 overflow-auto">{ai.transcript}</div></details>}
              </>
            ) : (!lead.aiCallStatus && <p className="text-sm text-slate-500">No AI call yet. When an AI qualification call completes, its summary, requirements, intent and recording appear here, and a qualified lead is moved to QUALIFIED automatically.</p>)}
          </div>
        );
      })()}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="card p-5 space-y-3">
          <h2 className="font-semibold">Lead details</h2>
          <div className="text-sm"><span className="text-slate-500">Owner:</span> {lead.owner?.name || 'Unassigned'}</div>
          <div className="text-sm"><span className="text-slate-500">Source:</span> {lead.source?.name || '-'}</div>
          <div className="text-sm"><span className="text-slate-500">Interested service:</span> {lead.interestedService || '-'}</div>
          <div className="text-sm"><span className="text-slate-500">Score:</span> {lead.score ?? '-'}</div>
          <div className="text-sm"><span className="text-slate-500">Next follow-up:</span> {lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleString() : '-'}</div>
          <div className="text-sm"><span className="text-slate-500">Notes:</span> {lead.notes || '-'}</div>
          <div className="pt-2 border-t">
            <label className="label">Schedule follow-up</label>
            <div className="flex gap-2"><input className="input" type="datetime-local" value={followUp} onChange={e=>setFollowUp(e.target.value)} /><button className="btn-secondary" onClick={saveFollowUp}>Save</button></div>
          </div>
          <div className="pt-2 border-t">
            <button className="btn-primary w-full" onClick={convertLead} disabled={lead.status === 'CONVERTED'}>{lead.status === 'CONVERTED' ? 'Already converted' : 'Convert to case'}</button>
            <p className="text-xs text-slate-500 mt-2">Creates a case in the vertical pipeline and marks lead as converted.</p>
          </div>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold mb-3">Log interaction</h2>
          <form onSubmit={addInteraction} className="space-y-3">
            <select className="input" value={note.type} onChange={e=>setNote({...note, type:e.target.value})}>
              {['CALL','WHATSAPP','EMAIL','MEETING','NOTE','WALK_IN'].map(t=><option key={t} value={t}>{t}</option>)}
            </select>
            <input className="input" placeholder="Subject" value={note.subject} onChange={e=>setNote({...note, subject:e.target.value})} />
            <textarea className="input min-h-24" placeholder="Details" value={note.content} onChange={e=>setNote({...note, content:e.target.value})} />
            <button className="btn-primary" type="submit">Add interaction</button>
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

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Tasks</h2>
          <div className="space-y-2">
            {(lead.tasks || []).map((t:any) => (
              <div key={t.id} className="border border-slate-200 rounded p-3 flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium text-sm">{t.title}</div>
                  <div className="text-xs text-slate-500">{t.status} • {t.priority || 'MEDIUM'} {t.dueAt ? `• due ${new Date(t.dueAt).toLocaleString()}` : ''}</div>
                </div>
                {t.status !== 'DONE' && <button className="btn-secondary text-xs" onClick={()=>markTaskDone(t.id)}>Done</button>}
              </div>
            ))}
            {(lead.tasks || []).length === 0 && <div className="text-sm text-slate-500">No tasks yet.</div>}
          </div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold mb-3">Interaction timeline</h2>
          <div className="space-y-2">
            {(lead.interactions || []).map((i:any) => (
              <div key={i.id} className="border border-slate-200 rounded p-3">
                <div className="text-sm font-medium">{i.type} {i.subject ? `— ${i.subject}` : ''}</div>
                <div className="text-xs text-slate-500">{new Date(i.occurredAt).toLocaleString()}</div>
                {i.content && <div className="text-sm mt-1 whitespace-pre-wrap">{i.content}</div>}
              </div>
            ))}
            {(lead.interactions || []).length === 0 && <div className="text-sm text-slate-500">No interactions yet.</div>}
          </div>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Linked cases</h2>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Title</th><th>Pipeline</th><th>Stage</th><th>Status</th></tr></thead><tbody>
          {(lead.cases || []).map((c:any) => <tr key={c.id}><td><a className="text-brand-600 hover:underline" href={`/cases/${c.id}`}>{c.title}</a></td><td>{c.pipeline?.name}</td><td>{c.currentStage?.name || '-'}</td><td>{c.status}</td></tr>)}
          {(lead.cases || []).length === 0 && <tr><td colSpan={4} className="py-4 text-slate-500">No linked cases.</td></tr>}
        </tbody></table></div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Complete activity timeline</h2>
        <div className="space-y-2">
          {[
            ...(lead.interactions||[]).map((i:any)=>({at:i.occurredAt, kind:'Interaction', title:`${i.type}${i.subject? ' — '+i.subject:''}`, detail:i.content||''})),
            ...(lead.tasks||[]).map((t:any)=>({at:t.createdAt, kind:'Task', title:`${t.title} (${t.status})`, detail:t.dueAt ? `Due ${new Date(t.dueAt).toLocaleString()}` : ''})),
            ...(lead.cases||[]).map((c:any)=>({at:c.createdAt, kind:'Case', title:`Case created: ${c.title}`, detail:c.status})),
          ].sort((a:any,b:any)=>new Date(b.at).getTime()-new Date(a.at).getTime()).map((e:any, idx:number)=>(
            <div key={idx} className="border border-slate-200 rounded p-3">
              <div className="flex items-center justify-between gap-2"><div className="text-sm font-medium"><span className="text-xs px-2 py-0.5 rounded bg-slate-100 mr-2">{e.kind}</span>{e.title}</div><div className="text-xs text-slate-500">{new Date(e.at).toLocaleString()}</div></div>
              {e.detail && <div className="text-sm text-slate-600 mt-1 whitespace-pre-wrap">{e.detail}</div>}
            </div>
          ))}
          {((lead.interactions||[]).length + (lead.tasks||[]).length + (lead.cases||[]).length) === 0 && <div className="text-sm text-slate-500">No activity yet.</div>}
        </div>
      </div>
    </div>
  );
}
