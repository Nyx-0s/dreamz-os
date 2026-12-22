'use client';
import { useState } from 'react';

type Source = { id: string; name: string; leadCount: number };

export function LeadSourcesManager({ initial, canManage }: { initial: Source[]; canManage: boolean }) {
  const [sources, setSources] = useState<Source[]>(initial);
  const [newName, setNewName] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  async function call(url: string, method: string, body?: any) {
    setErr(''); setMsg('');
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Request failed'); return null; }
    return d;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    const d = await call('/api/lead-sources', 'POST', { name });
    setBusy(false);
    if (!d?.source) return;
    setSources((list) => [...list, d.source].sort((a, b) => a.name.localeCompare(b.name)));
    setNewName(''); setMsg(`Added "${d.source.name}".`);
  }

  async function saveEdit(id: string) {
    const name = editName.trim();
    if (!name) return;
    setBusy(true);
    const d = await call(`/api/lead-sources/${id}`, 'PATCH', { name });
    setBusy(false);
    if (!d?.source) return;
    setSources((list) => list.map((s) => (s.id === id ? { ...s, name: d.source.name } : s)).sort((a, b) => a.name.localeCompare(b.name)));
    setEditId(null); setMsg(`Renamed to "${d.source.name}".`);
  }

  async function remove(s: Source) {
    const hint = s.leadCount > 0 ? ` It is used by ${s.leadCount} lead(s) — the server will refuse if it is still in use.` : '';
    if (!confirm(`Delete lead source "${s.name}"?${hint}`)) return;
    setBusy(true);
    const d = await call(`/api/lead-sources/${s.id}`, 'DELETE');
    setBusy(false);
    if (!d) return;
    setSources((list) => list.filter((x) => x.id !== s.id));
    setMsg(`Deleted "${s.name}".`);
  }

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <h2 className="font-semibold">Lead sources</h2>
          <p className="text-xs text-slate-500 mt-1">Where leads come from — shown in the lead form and in source quality reports. Renaming keeps every lead linked; a source still used by leads cannot be deleted.</p>
        </div>
        <span className="text-xs text-slate-500">{sources.length} source{sources.length === 1 ? '' : 's'}</span>
      </div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2 mb-3" role="alert">{err}</div>}
      {msg && <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded p-2 mb-3">{msg}</div>}
      <div className="divide-y divide-[#eceee6]">
        {sources.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm flex-wrap">
            {editId === s.id ? (
              <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                <input className="input py-1 text-sm flex-1" value={editName} onChange={(e) => setEditName(e.target.value)} aria-label={`New name for ${s.name}`} autoFocus onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveEdit(s.id); } if (e.key === 'Escape') setEditId(null); }} />
                <button type="button" className="btn-primary text-xs py-1.5" disabled={busy || !editName.trim()} onClick={() => saveEdit(s.id)}>Save</button>
                <button type="button" className="btn-secondary text-xs py-1.5" onClick={() => setEditId(null)}>Cancel</button>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-xs text-slate-500">{s.leadCount} lead{s.leadCount === 1 ? '' : 's'}</span>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <button type="button" className="btn-secondary text-xs py-1.5" onClick={() => { setEditId(s.id); setEditName(s.name); setErr(''); setMsg(''); }}>Rename</button>
                    <button type="button" className="btn-secondary text-xs py-1.5 text-red-700" disabled={busy} onClick={() => remove(s)}>Delete</button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        {sources.length === 0 && <div className="text-sm text-slate-500 py-3">No lead sources yet.</div>}
      </div>
      {canManage ? (
        <form onSubmit={add} className="flex gap-2 mt-4 flex-wrap">
          <input className="input flex-1 min-w-[200px]" placeholder="New source name (e.g. Walk-in, Instagram…)" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} aria-label="New lead source name" />
          <button className="btn-primary" disabled={busy || newName.trim().length < 2}>Add source</button>
        </form>
      ) : (
        <p className="text-xs text-slate-500 mt-4">Only managers and settings admins can add, rename or delete lead sources.</p>
      )}
    </div>
  );
}
