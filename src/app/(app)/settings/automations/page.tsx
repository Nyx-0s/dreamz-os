'use client';
import { useEffect, useState } from 'react';

export default function AutomationsPage() {
  const [rules, setRules] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    const [r,l] = await Promise.all([
      fetch('/api/automations/rules').then(r=>r.json()).catch(()=>({rules:[]})),
      fetch('/api/automations/logs').then(r=>r.json()).catch(()=>({logs:[]})),
    ]);
    setRules(r.rules||[]); setLogs(l.logs||[]);
  }
  useEffect(()=>{ load(); }, []);

  async function run(dryRun:boolean, approved=false) {
    setErr(''); setLoading(true); setResult(null);
    const res = await fetch('/api/automations/run', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ dryRun, approved }) });
    const d = await res.json();
    setLoading(false);
    if (!res.ok) { setErr(d.error || 'Failed'); return; }
    setResult(d); await load();
  }

  async function toggle(ruleId:string, patch:any) {
    setErr('');
    const res = await fetch('/api/automations/rules', { method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ ruleId, ...patch }) });
    const d = await res.json().catch(()=>({}));
    if (!res.ok) { setErr(d.error || 'Update failed'); return; }
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div><h1 className="text-2xl font-bold">Automation Engine</h1><p className="text-sm text-slate-500">Configurable rules with persisted enable/approval settings. Scheduler endpoint: POST /api/automations/scheduler (x-automation-secret). Rules marked "require approval" are skipped by scheduler and non-approved manual runs.</p></div>
        <div className="flex gap-2"><button className="btn-secondary" disabled={loading} onClick={()=>run(true,false)}>Dry run</button><button className="btn-secondary" disabled={loading} onClick={()=>run(false,false)}>Run now</button><button className="btn-primary" disabled={loading} onClick={()=>run(false,true)}>{loading?'Running...':'Run now (approved)'}</button></div>
      </div>
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {result && <div className="card p-5"><h2 className="font-semibold mb-2">Last run result</h2><pre className="text-xs whitespace-pre-wrap bg-slate-50 p-3 rounded border overflow-auto">{JSON.stringify(result, null, 2)}</pre></div>}

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Rules (persisted)</h2>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>Rule</th><th>Trigger</th><th>Enabled</th><th>Approval</th><th>Last run</th><th>Description</th></tr></thead><tbody>
          {rules.map((r:any)=><tr key={r.id}><td className="font-medium">{r.name}<div className="text-xs text-slate-400">{r.id}</div></td><td>{r.trigger}</td><td><button className="underline text-xs" onClick={()=>toggle(r.id,{enabled: !r.enabled})}>{r.enabled ? 'Enabled' : 'Disabled'}</button></td><td><button className="underline text-xs" onClick={()=>toggle(r.id,{requireApproval: !r.requireApproval})}>{r.requireApproval ? 'Required' : 'Not required'}</button></td><td className="text-xs text-slate-500">{r.lastRunAt ? new Date(r.lastRunAt).toLocaleString() : '-'}</td><td className="text-sm text-slate-600">{r.description}</td></tr>)}
          {rules.length===0 && <tr><td colSpan={6} className="py-4 text-slate-500">No rules visible (check permissions).</td></tr>}
        </tbody></table></div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Execution history (audit log)</h2>
        <div className="space-y-2">{logs.map((l:any)=>(<div key={l.id} className="border rounded p-3 text-sm"><div className="flex justify-between gap-3"><div className="font-medium">{l.action} - {l.summary || l.entityId}</div><div className="text-xs text-slate-500">{new Date(l.createdAt).toLocaleString()}</div></div>{l.after?.ruleId && <div className="text-xs text-slate-500 mt-1">rule: {String(l.after.ruleId)}</div>}</div>))}{logs.length===0 && <div className="text-sm text-slate-500">No automation runs yet.</div>}</div>
      </div>
    </div>
  );
}
