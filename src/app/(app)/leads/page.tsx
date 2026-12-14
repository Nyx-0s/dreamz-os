'use client';
import { useEffect, useState } from 'react';

type Lead = { id: string; vertical: string; status: string; score?: number | null; interestedService?: string | null; notes?: string | null; nextFollowUpAt?: string | null; createdAt: string; person: { firstName: string; lastName?: string | null; phone?: string | null; email?: string | null }; owner?: { id: string; name: string } | null; source?: { name: string } | null };
type UserOpt = { id: string; name: string; email: string };

const verticals = ['IMMIGRATION','ACADEMY','MBBS','EDUCATION','INFRA','FOUNDATION','GENERAL'];
const statuses = ['NEW','CONTACTED','QUALIFIED','CONVERTED','LOST','ARCHIVED'];

export default function LeadsPage() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [users, setUsers] = useState<UserOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [verticalFilter, setVerticalFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [form, setForm] = useState({ firstName:'', lastName:'', email:'', phone:'', vertical:'IMMIGRATION', interestedService:'', sourceName:'Website', notes:'', score:'' });
  const [saving, setSaving] = useState(false);

  async function load(p = page) {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p), limit: '25' });
    if (q) params.set('q', q);
    if (statusFilter) params.set('status', statusFilter);
    if (verticalFilter) params.set('vertical', verticalFilter);
    const [lRes, uRes] = await Promise.all([fetch('/api/leads?' + params.toString()), fetch('/api/users').catch(()=>null)]);
    const data = await lRes.json();
    if (!lRes.ok) setError(data.error || 'Failed to load');
    else { setLeads(data.leads || []); setTotalPages(data.pagination?.pages || 1); setTotal(data.pagination?.total || (data.leads||[]).length); setPage(data.pagination?.page || p); }
    if (uRes && uRes.ok) { const ud = await uRes.json(); setUsers(ud.users || []); }
    setLoading(false);
  }
  useEffect(() => { load(1); }, []);
  useEffect(() => { const t = setTimeout(()=>load(1), 300); return ()=>clearTimeout(t); }, [q, statusFilter, verticalFilter]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setError('');
    const payload = { ...form, score: form.score ? Number(form.score) : undefined };
    const res = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json(); setSaving(false);
    if (!res.ok) { setError(data.error || 'Failed to create lead'); return; }
    setForm({ firstName:'', lastName:'', email:'', phone:'', vertical:'IMMIGRATION', interestedService:'', sourceName:'Website', notes:'', score:'' });
    await load();
  }

  async function patchLead(id: string, payload: any) {
    const res = await fetch(`/api/leads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json();
    if (!res.ok) { setError(data.error || 'Update failed'); return; }
    await load();
  }

  async function archiveLead(id: string) {
    if (!confirm('Archive this lead?')) return;
    const res = await fetch(`/api/leads/${id}`, { method: 'DELETE' });
    if (!res.ok) { const d = await res.json(); setError(d.error || 'Archive failed'); return; }
    await load();
  }

  const filtered = leads.filter(l => {
    const hay = `${l.person.firstName} ${l.person.lastName||''} ${l.person.phone||''} ${l.person.email||''} ${l.interestedService||''}`.toLowerCase();
    if (q && !hay.includes(q.toLowerCase())) return false;
    if (statusFilter && l.status !== statusFilter) return false;
    if (verticalFilter && l.vertical !== verticalFilter) return false;
    return true;
  });

  function exportCsv() {
    const rows = [['Name','Phone','Email','Vertical','Service','Status','Score','Owner','Source','Created']];
    filtered.forEach(l => rows.push([`${l.person.firstName} ${l.person.lastName||''}`.trim(), l.person.phone||'', l.person.email||'', l.vertical, l.interestedService||'', l.status, String(l.score ?? ''), l.owner?.name||'', l.source?.name||'', new Date(l.createdAt).toLocaleDateString()]));
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'leads.csv'; a.click();
  }

  return (
    <div className="space-y-6 perspective">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-slate-500 mb-2">Sales / Pipeline / Conversion</div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-[#141414]">CRM Command</h1>
          <p className="text-sm text-slate-500">Capture, assign, qualify, follow up and convert leads across all Dreamz verticals.</p>
        </div>
        <button className="btn-secondary" onClick={exportCsv}>Export CSV</button>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-4">Create lead</h2>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div><label className="label">First name *</label><input className="input" value={form.firstName} onChange={e=>setForm({...form, firstName:e.target.value})} required /></div>
          <div><label className="label">Last name</label><input className="input" value={form.lastName} onChange={e=>setForm({...form, lastName:e.target.value})} /></div>
          <div><label className="label">Phone *</label><input className="input" value={form.phone} onChange={e=>setForm({...form, phone:e.target.value})} required /></div>
          <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={e=>setForm({...form, email:e.target.value})} /></div>
          <div><label className="label">Vertical *</label><select className="input" value={form.vertical} onChange={e=>setForm({...form, vertical:e.target.value})}>{verticals.map(v=><option key={v} value={v}>{v}</option>)}</select></div>
          <div><label className="label">Interested service</label><input className="input" value={form.interestedService} onChange={e=>setForm({...form, interestedService:e.target.value})} /></div>
          <div><label className="label">Source</label><input className="input" value={form.sourceName} onChange={e=>setForm({...form, sourceName:e.target.value})} /></div>
          <div><label className="label">Score (0-100)</label><input className="input" type="number" min="0" max="100" value={form.score} onChange={e=>setForm({...form, score:e.target.value})} /></div>
          <div className="md:col-span-4"><label className="label">Notes</label><input className="input" value={form.notes} onChange={e=>setForm({...form, notes:e.target.value})} /></div>
          <div className="md:col-span-4 flex items-center gap-3"><button className="btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Create lead'}</button>{error && <span className="text-sm text-red-600">{error}</span>}</div>
        </form>
      </div>

      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-semibold">Leads ({total})</h2>
          <div className="flex flex-wrap gap-2">
            <input className="input w-56" placeholder="Search name/phone/email..." value={q} onChange={e=>setQ(e.target.value)} />
            <select className="input w-40" value={verticalFilter} onChange={e=>setVerticalFilter(e.target.value)}><option value="">All verticals</option>{verticals.map(v=><option key={v} value={v}>{v}</option>)}</select>
            <select className="input w-40" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All statuses</option>{statuses.map(s=><option key={s} value={s}>{s}</option>)}</select>
            <button className="btn-secondary" onClick={()=>load(page)}>Refresh</button>
          </div>
        </div>
        {loading ? <div className="text-sm text-slate-500">Loading...</div> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Name</th><th>Phone</th><th>Vertical</th><th>Service</th><th>Status</th><th>Owner</th><th>Source</th><th>Next follow-up</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map(l => (
                  <tr key={l.id}>
                    <td className="font-medium"><a className="text-brand-700 hover:underline" href={`/leads/${l.id}`}>{l.person.firstName} {l.person.lastName || ''}</a><div className="text-xs text-slate-400">{l.person.email || ''}</div></td>
                    <td>{l.person.phone || '-'}</td>
                    <td><span className="px-2 py-1 rounded bg-slate-100 text-xs">{l.vertical}</span></td>
                    <td>{l.interestedService || '-'}</td>
                    <td>
                      <select className="input py-1 text-xs" value={l.status} onChange={e=>patchLead(l.id, { status: e.target.value })}>
                        {statuses.map(s=><option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td>
                      <select className="input py-1 text-xs" value={l.owner?.id || ''} onChange={e=>patchLead(l.id, { ownerId: e.target.value || null })}>
                        <option value="">Unassigned</option>
                        {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                    </td>
                    <td>{l.source?.name || '-'}</td>
                    <td>{l.nextFollowUpAt ? new Date(l.nextFollowUpAt).toLocaleDateString() : '-'}</td>
                    <td className="space-x-2">
                      <button className="text-xs text-red-600 hover:underline" onClick={()=>archiveLead(l.id)}>Archive</button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && <tr><td colSpan={9} className="py-6 text-slate-500">No leads found.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between mt-4 text-sm">
          <div className="text-slate-500">Page {page} of {totalPages} ({total} leads)</div>
          <div className="flex gap-2">
            <button className="btn-secondary" disabled={page<=1} onClick={()=>load(page-1)}>Prev</button>
            <button className="btn-secondary" disabled={page>=totalPages} onClick={()=>load(page+1)}>Next</button>
          </div>
        </div>
      </div>
    </div>
  );
}
