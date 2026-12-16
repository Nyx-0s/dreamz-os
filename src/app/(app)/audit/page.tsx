'use client';
import { useEffect, useState } from 'react';

export default function AuditExplorerPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [entityType, setEntityType] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    setLoading(true); setErr('');
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (entityType) params.set('entityType', entityType);
      if (action) params.set('action', action);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const res = await fetch('/api/audit-logs?' + params.toString());
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed to load audit logs');
      setLogs(d.logs || []);
    } catch (e: any) { setErr(e.message || 'Failed'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Audit & Activity Explorer</h1>
        <p className="text-sm text-slate-500">Authorized activity trail for changes, approvals, AI events, and automation runs. Sensitive payload values are not exposed.</p>
      </div>
      <div className="card p-4 grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
        <div><label className="block text-xs text-slate-500 mb-1">Search</label><input className="input" value={q} onChange={e=>setQ(e.target.value)} placeholder="summary, entity, action" /></div>
        <div><label className="block text-xs text-slate-500 mb-1">Entity type</label><input className="input" value={entityType} onChange={e=>setEntityType(e.target.value)} placeholder="Lead, Payment..." /></div>
        <div><label className="block text-xs text-slate-500 mb-1">Action</label><input className="input" value={action} onChange={e=>setAction(e.target.value)} placeholder="CREATE, AI_..." /></div>
        <div><label className="block text-xs text-slate-500 mb-1">From</label><input className="input" type="date" value={from} onChange={e=>setFrom(e.target.value)} /></div>
        <div><label className="block text-xs text-slate-500 mb-1">To</label><input className="input" type="date" value={to} onChange={e=>setTo(e.target.value)} /></div>
        <div className="flex gap-2"><button className="btn-primary" onClick={load} disabled={loading}>{loading?'Loading...':'Filter'}</button><button className="btn-secondary" onClick={()=>{setQ('');setEntityType('');setAction('');setFrom('');setTo(''); setTimeout(load,0);}}>Reset</button></div>
      </div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      <div className="card p-5 overflow-x-auto">
        <table className="table"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th><th>Data</th></tr></thead><tbody>
          {logs.map((l:any)=> (
            <tr key={l.id}>
              <td className="text-xs text-slate-500 whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
              <td>{l.actor?.name || <span className="text-slate-400">System</span>}</td>
              <td><span className="px-2 py-1 rounded-full bg-[#f3f5ef] border border-[#dde1d7] text-[11px]">{l.action}</span></td>
              <td className="text-xs">{l.entityType}{l.entityId ? <div className="text-slate-400 font-mono">{String(l.entityId).slice(0,8)}</div> : null}</td>
              <td className="text-sm">{l.summary || '-'}</td>
              <td className="text-xs text-slate-400">{l.hasBefore||l.hasAfter ? 'metadata recorded' : '-'}</td>
            </tr>
          ))}
          {!loading && logs.length===0 && <tr><td colSpan={6} className="py-6 text-slate-500">No audit logs found for the selected filters.</td></tr>}
        </tbody></table>
      </div>
    </div>
  );
}
