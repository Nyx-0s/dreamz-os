'use client';
import { useEffect, useState } from 'react';
import { ReceptionLeadPanel } from '@/components/reception-lead-panel';

type Lead = { id: string; vertical: string; status: string; score?: number | null; aiQualified?: boolean; aiIntent?: string | null; interestedService?: string | null; notes?: string | null; nextFollowUpAt?: string | null; createdAt: string; person: { firstName: string; lastName?: string | null; phone?: string | null; email?: string | null }; owner?: { id: string; name: string } | null; source?: { name: string } | null; sheet?: { id: string; name: string } | null };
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
  const emptyForm = { firstName:'', lastName:'', email:'', phone:'', vertical:'IMMIGRATION', interestedService:'', sourceName:'Website', customSource:'', notes:'', score:'', ownerId:'' };
  const [form, setForm] = useState(emptyForm);
  const [sources, setSources] = useState<{ id: string; name: string }[]>([]);
  const [canAssign, setCanAssign] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [bulkStatus, setBulkStatus] = useState('CONTACTED');
  const [bulkOwner, setBulkOwner] = useState('');
  const [savedViews, setSavedViews] = useState<any[]>([]);
  const [viewName, setViewName] = useState('');

  async function load(p = page) {
    setLoading(true);
    const params = new URLSearchParams({ page: String(p), limit: '25' });
    if (q) params.set('q', q);
    if (statusFilter) params.set('status', statusFilter);
    if (verticalFilter) params.set('vertical', verticalFilter);
    const [lRes, uRes, sRes] = await Promise.all([fetch('/api/leads?' + params.toString()), fetch('/api/users/options').catch(()=>null), fetch('/api/lead-sources').catch(()=>null)]);
    const data = await lRes.json();
    if (!lRes.ok) setError(data.error || 'Failed to load');
    else { setLeads(data.leads || []); setTotalPages(data.pagination?.pages || 1); setTotal(data.pagination?.total || (data.leads||[]).length); setPage(data.pagination?.page || p); }
    if (uRes && uRes.ok) { const ud = await uRes.json(); setUsers(ud.users || []); setCanAssign(!!ud.canAssign); }
    if (sRes && sRes.ok) { const sd = await sRes.json(); setSources(sd.sources || []); }
    setLoading(false);
  }
  useEffect(() => { load(1); try { setSavedViews(JSON.parse(localStorage.getItem('dreamz_lead_views')||'[]')); } catch {} }, []);
  useEffect(() => { const t = setTimeout(()=>load(1), 300); return ()=>clearTimeout(t); }, [q, statusFilter, verticalFilter]);

  function saveCurrentView() {
    if (!viewName.trim()) return;
    const next = [...savedViews.filter((v:any)=>v.name!==viewName.trim()), { name: viewName.trim(), q, statusFilter, verticalFilter }];
    setSavedViews(next); localStorage.setItem('dreamz_lead_views', JSON.stringify(next)); setViewName('');
  }
  function applyView(v:any) { setQ(v.q||''); setStatusFilter(v.statusFilter||''); setVerticalFilter(v.verticalFilter||''); }
  function deleteView(name:string) { const next = savedViews.filter((v:any)=>v.name!==name); setSavedViews(next); localStorage.setItem('dreamz_lead_views', JSON.stringify(next)); }
  const selectedIds = Object.keys(selected).filter(k=>selected[k]);
  async function runBulk(action:'assign'|'status') {
    if (selectedIds.length === 0) return;
    if (!confirm(`Apply bulk ${action} to ${selectedIds.length} lead(s)?`)) return;
    const body: any = { leadIds: selectedIds, action };
    if (action === 'assign') body.ownerId = bulkOwner;
    if (action === 'status') body.status = bulkStatus;
    const res = await fetch('/api/leads/bulk', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    const d = await res.json();
    if (!res.ok) { setError(d.error || 'Bulk action failed'); return; }
    setSelected({}); await load(page);
    if (d.failed) setError(`Bulk ${action}: ${d.success} succeeded, ${d.failed} failed.`);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setError('');
    const { customSource, ...rest } = form;
    const payload = { ...rest, sourceName: (form.sourceName === '__other' ? customSource.trim() : form.sourceName) || undefined, score: form.score ? Number(form.score) : undefined, ownerId: form.ownerId || undefined };
    const res = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await res.json(); setSaving(false);
    if (!res.ok) { setError(data.error || 'Failed to create lead'); return; }
    setForm({ ...emptyForm, sourceName: sources[0]?.name || 'Website', ownerId: form.ownerId });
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

      <ReceptionLeadPanel onCreated={() => load(1)} />

      <div className="card p-5">
        <h2 className="font-semibold mb-4">Create lead</h2>
        <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div><label className="label">First name *</label><input className="input" value={form.firstName} onChange={e=>setForm({...form, firstName:e.target.value})} required /></div>
          <div><label className="label">Last name</label><input className="input" value={form.lastName} onChange={e=>setForm({...form, lastName:e.target.value})} /></div>
          <div><label className="label">Phone *</label><input className="input" value={form.phone} onChange={e=>setForm({...form, phone:e.target.value})} required /></div>
          <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={e=>setForm({...form, email:e.target.value})} /></div>
          <div><label className="label">Vertical *</label><select className="input" value={form.vertical} onChange={e=>setForm({...form, vertical:e.target.value})}>{verticals.map(v=><option key={v} value={v}>{v}</option>)}</select></div>
          <div><label className="label">Interested service</label><input className="input" value={form.interestedService} onChange={e=>setForm({...form, interestedService:e.target.value})} /></div>
          <div><label className="label">Source</label><select className="input" value={form.sourceName} onChange={e=>setForm({...form, sourceName:e.target.value})}>{sources.length === 0 && <option value="Website">Website</option>}{sources.map(s=><option key={s.id} value={s.name}>{s.name}</option>)}<option value="__other">Other (type below)…</option></select></div>
          <div><label className="label">Assign to (owner)</label><select className="input" value={form.ownerId} onChange={e=>setForm({...form, ownerId:e.target.value})} disabled={!canAssign} title={canAssign ? 'Assign this lead to any active employee' : 'Ask a manager or Team Leader to assign leads to others'}><option value="">Me (default)</option>{users.map((u:any)=><option key={u.id} value={u.id}>{u.name}</option>)}</select>{!canAssign && <div className="text-[11px] text-slate-500 mt-1">New leads are assigned to you. Managers and Team Leaders can assign to anyone.</div>}</div>
          {form.sourceName === '__other' && <div><label className="label">New source name</label><input className="input" value={form.customSource} onChange={e=>setForm({...form, customSource:e.target.value})} placeholder="e.g. Walk-in" maxLength={60} required /></div>}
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
        <div className="flex flex-wrap items-center gap-2 mb-4 text-xs">
          <input className="input w-44" placeholder="Save view as..." value={viewName} onChange={e=>setViewName(e.target.value)} />
          <button className="btn-secondary" onClick={saveCurrentView}>Save view</button>
          {savedViews.map((v:any)=>(<span key={v.name} className="inline-flex items-center gap-1 border rounded-full px-2 py-1 bg-[#faf8f1]"><button onClick={()=>applyView(v)} className="underline">{v.name}</button><button onClick={()=>deleteView(v.name)} className="text-red-600">×</button></span>))}
        </div>
        {selectedIds.length > 0 && (
          <div className="mb-4 p-3 border rounded bg-[#fbfaf5] flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{selectedIds.length} selected</span>
            <select className="input w-40" value={bulkStatus} onChange={e=>setBulkStatus(e.target.value)}>{statuses.map(s=><option key={s} value={s}>{s}</option>)}</select>
            <button className="btn-secondary" onClick={()=>runBulk('status')}>Bulk status</button>
            <select className="input w-48" value={bulkOwner} onChange={e=>setBulkOwner(e.target.value)}><option value="">Assign to...</option>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select>
            <button className="btn-secondary" onClick={()=>runBulk('assign')}>Bulk assign</button>
            <button className="btn-secondary" onClick={()=>setSelected({})}>Clear</button>
          </div>
        )}
        {loading ? <div className="text-sm text-slate-500">Loading...</div> : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th><input type="checkbox" checked={filtered.length>0 && filtered.every(l=>selected[l.id])} onChange={e=>{const next={...selected}; filtered.forEach(l=>next[l.id]=e.target.checked); setSelected(next);}} /></th><th>Name</th><th>Phone</th><th>Vertical</th><th>Service</th><th>Status</th><th>Owner</th><th>Source</th><th>Next follow-up</th><th>Actions</th></tr></thead>
              <tbody>
                {filtered.map(l => (
                  <tr key={l.id}>
                    <td><input type="checkbox" checked={!!selected[l.id]} onChange={e=>setSelected(prev=>({...prev,[l.id]:e.target.checked}))} /></td>
                    <td className="font-medium"><a className="text-brand-700 hover:underline" href={`/leads/${l.id}`}>{l.person.firstName} {l.person.lastName || ''}</a><div className="text-xs text-slate-400">{l.person.email || ''}</div></td>
                    <td>{l.person.phone || '-'}</td>
                    <td><span className="px-2 py-1 rounded bg-slate-100 text-xs">{l.vertical}</span>{l.sheet && <div className="mt-1"><span className="px-2 py-0.5 rounded bg-[#f3edd9] text-[10px] text-[#7a6420]" title={`Imported from the lead sheet "${l.sheet.name}"`}>Sheet: {l.sheet.name}</span></div>}</td>
                    <td>{l.interestedService || '-'}</td>
                    <td>
                      <select className="input py-1 text-xs" value={l.status} onChange={e=>patchLead(l.id, { status: e.target.value })}>
                        {statuses.map(s=><option key={s} value={s}>{s}</option>)}
                      </select>
                      {l.aiQualified && <div className="mt-1" title={`AI qualified${l.aiIntent ? ' · intent: ' + l.aiIntent : ''}`}><span className="badge badge-success text-[10px]">AI qualified</span></div>}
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
