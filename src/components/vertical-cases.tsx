'use client';
import { useEffect, useState } from 'react';

type Case = { id: string; title: string; status: string; vertical: string; createdAt: string; person: { firstName: string; lastName?: string | null }; owner?: { name: string } | null; pipeline: { id: string; name: string }; currentStage?: { id: string; name: string } | null };
type Person = { id: string; firstName: string; lastName?: string | null; phone?: string | null };
type Pipeline = { id: string; name: string; vertical: string; stages: { id: string; name: string; order: number }[] };

export function VerticalCases({ vertical, title, description }: { vertical: string; title: string; description: string }) {
  const [cases, setCases] = useState<Case[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ personId: '', pipelineId: '', title: '', notes: '' });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const [cRes, pRes, pipeRes] = await Promise.all([fetch(`/api/cases?vertical=${vertical}`), fetch('/api/people'), fetch('/api/pipelines')]);
    const c = await cRes.json(); const p = await pRes.json(); const pipes = await pipeRes.json();
    if (!cRes.ok) setError(c.error || 'Failed to load cases');
    setCases(c.cases || []);
    setPeople(p.people || []);
    const vPipes = (pipes.pipelines || []).filter((x: Pipeline) => x.vertical === vertical);
    setPipelines(vPipes);
    setForm(f => ({ ...f, pipelineId: f.pipelineId || vPipes[0]?.id || '', personId: f.personId || (p.people || [])[0]?.id || '' }));
    setLoading(false);
  }
  useEffect(() => { load(); }, [vertical]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setError('');
    const res = await fetch('/api/cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, vertical }) });
    const data = await res.json(); setSaving(false);
    if (!res.ok) { setError(data.error || 'Failed to create case'); return; }
    setForm(f => ({ ...f, title: '', notes: '' }));
    await load();
  }

  async function moveStage(caseId: string, toStageId: string) {
    if (!toStageId) return;
    const reason = prompt('Reason for stage change (optional):') || undefined;
    const res = await fetch(`/api/cases/${caseId}/stage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ toStageId, reason }) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Stage change failed'); return; }
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-slate-500">{description}</p>
      </div>
      <div className="card p-5">
        <h2 className="font-semibold mb-4">Create case</h2>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div><label className="label">Person *</label><select className="input" value={form.personId} onChange={e=>setForm({...form, personId:e.target.value})} required><option value="">Select person</option>{people.map(p=><option key={p.id} value={p.id}>{p.firstName} {p.lastName || ''} ({p.phone || 'no phone'})</option>)}</select></div>
          <div><label className="label">Pipeline *</label><select className="input" value={form.pipelineId} onChange={e=>setForm({...form, pipelineId:e.target.value})} required><option value="">Select pipeline</option>{pipelines.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div className="md:col-span-2"><label className="label">Case title *</label><input className="input" value={form.title} onChange={e=>setForm({...form, title:e.target.value})} required placeholder="e.g. Aman Sharma - Canada Study Visa" /></div>
          <div className="md:col-span-2"><label className="label">Notes</label><input className="input" value={form.notes} onChange={e=>setForm({...form, notes:e.target.value})} /></div>
          <div className="md:col-span-2 flex items-center gap-3"><button className="btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Create case'}</button>{error && <span className="text-sm text-red-600">{error}</span>}</div>
        </form>
        {pipelines.length === 0 && <p className="text-xs text-amber-700 mt-3">No pipeline configured for {vertical}. Run seed or create one in Pipelines.</p>}
      </div>
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4"><h2 className="font-semibold">Cases ({cases.length})</h2><button className="btn-secondary" onClick={load}>Refresh</button></div>
        {loading ? <div className="text-sm text-slate-500">Loading...</div> : (
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Title</th><th>Person</th><th>Pipeline</th><th>Current stage</th><th>Move to stage</th><th>Status</th><th>Owner</th></tr></thead><tbody>
            {cases.map(c => {
              const pipe = pipelines.find(p => p.id === c.pipeline.id);
              return (
                <tr key={c.id}>
                  <td className="font-medium"><a className="text-brand-700 hover:underline" href={`/cases/${c.id}`}>{c.title}</a></td>
                  <td>{c.person.firstName} {c.person.lastName || ''}</td>
                  <td>{c.pipeline.name}</td>
                  <td>{c.currentStage?.name || '-'}</td>
                  <td>
                    <select className="input py-1 text-xs" defaultValue="" onChange={e=>{ if(e.target.value) moveStage(c.id, e.target.value); e.target.value=''; }}>
                      <option value="">Move...</option>
                      {(pipe?.stages || []).map(s => <option key={s.id} value={s.id}>{s.order}. {s.name}</option>)}
                    </select>
                  </td>
                  <td>{c.status}</td>
                  <td>{c.owner?.name || '-'}</td>
                </tr>
              );
            })}
            {cases.length === 0 && <tr><td colSpan={7} className="py-6 text-slate-500">No cases yet.</td></tr>}
          </tbody></table></div>
        )}
      </div>
    </div>
  );
}
