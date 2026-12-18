'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export type TaskAssignee = { id: string; name: string; role: string; department: string | null };
export type TaskTarget = { id: string; label: string };

/**
 * Org-wide task assignment for the MD/CEO leadership view and the Super Admin command centre.
 * Posts to the real /api/tasks endpoint: the task is stored, assigned to the chosen person and
 * optionally linked to any lead or case.
 */
export function LeadershipTaskForm({ assignees, leads, cases }: { assignees: TaskAssignee[]; leads: TaskTarget[]; cases: TaskTarget[] }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState(assignees[0]?.id || '');
  const [related, setRelated] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [dueAt, setDueAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(''); setErr('');
    if (!title.trim()) { setErr('Write what needs to be done.'); return; }
    if (!assigneeId) { setErr('Choose who the task is for.'); return; }
    setBusy(true);
    const [kind, targetId] = related ? related.split(':') : [];
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          assigneeId,
          priority,
          dueAt: dueAt ? new Date(dueAt).toISOString() : undefined,
          ...(kind === 'lead' && targetId ? { leadId: targetId } : {}),
          ...(kind === 'case' && targetId ? { caseId: targetId } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not assign the task.'); setBusy(false); return; }
      const who = assignees.find((a) => a.id === assigneeId)?.name || 'the assignee';
      setMsg(`Task assigned to ${who}${related ? ' and linked to the selected record' : ''}.`);
      setTitle(''); setRelated(''); setDueAt('');
      router.refresh();
    } catch {
      setErr('Network error while assigning the task.');
    }
    setBusy(false);
  }

  return (
    <div className="card p-5 border-l-4 border-l-[#7a1f2d]">
      <div className="flex items-start justify-between gap-2 flex-wrap mb-3">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Assign work</div>
          <h2 className="font-semibold text-lg tracking-tight">Assign a task to anyone</h2>
          <p className="text-xs text-slate-500 mt-1">Leadership can give a task to any active person and attach it to any lead or case. The assignee sees it in their workspace straight away.</p>
        </div>
      </div>
      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5 mb-3" role="alert">{err}</div>}
      {msg && <div className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-2.5 mb-3" role="status">{msg}</div>}
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-end">
        <div className="xl:col-span-1">
          <label className="block text-xs text-slate-500 mb-1" htmlFor="lt-title">Task</label>
          <input id="lt-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Call the Sharma family today" maxLength={200} />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1" htmlFor="lt-assignee">Assign to</label>
          <select id="lt-assignee" className="input" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>{a.name} — {a.role}{a.department ? ` · ${a.department}` : ''}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1" htmlFor="lt-related">Related to (optional)</label>
          <select id="lt-related" className="input" value={related} onChange={(e) => setRelated(e.target.value)}>
            <option value="">Not linked to a lead or case</option>
            {leads.length > 0 && (
              <optgroup label="Leads">
                {leads.map((l) => <option key={l.id} value={`lead:${l.id}`}>{l.label}</option>)}
              </optgroup>
            )}
            {cases.length > 0 && (
              <optgroup label="Cases">
                {cases.map((c) => <option key={c.id} value={`case:${c.id}`}>{c.label}</option>)}
              </optgroup>
            )}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs text-slate-500 mb-1" htmlFor="lt-priority">Priority</label>
            <select id="lt-priority" className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="LOW">LOW</option><option value="MEDIUM">MEDIUM</option><option value="HIGH">HIGH</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1" htmlFor="lt-due">Due</label>
            <input id="lt-due" className="input" type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </div>
        </div>
        <div className="md:col-span-2 xl:col-span-4">
          <button className="btn-primary text-sm" type="submit" disabled={busy || assignees.length === 0}>{busy ? 'Assigning…' : 'Assign task'}</button>
          {assignees.length === 0 && <span className="text-xs text-slate-500 ml-2">No active users to assign to yet.</span>}
        </div>
      </form>
    </div>
  );
}
