'use client';
import { useCallback, useEffect, useState } from 'react';

type Sig = { id:string; userId:string; fullName:string; email:string|null; documentTitle:string; registerItemId:string|null; fileId:string|null; signedAt:string };
type RegItem = { id:string; title:string; category:string; status:string; fileId:string|null };

export function LegalSign({ isAdmin, currentName }: { isAdmin: boolean; currentName: string }) {
  const [sigs, setSigs] = useState<Sig[]>([]);
  const [items, setItems] = useState<RegItem[]>([]);
  const [name, setName] = useState(currentName || '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [myUserId, setMyUserId] = useState<string>('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/legal/signatures');
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not load signatures'); return; }
      setSigs(d.signatures || []);
      setItems(d.registerItems || []);
      if (d.myUserId) setMyUserId(d.myUserId);
    } catch (e:any) { setErr(e.message || 'Could not load'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function sign(documentTitle: string, registerItemId?: string|null, fileId?: string|null) {
    setErr(''); setMsg('');
    const fullName = name.trim();
    if (fullName.length < 2) { setErr('Type your full name to sign.'); return; }
    setBusy(documentTitle);
    try {
      const res = await fetch('/api/legal/signatures', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ fullName, documentTitle, registerItemId: registerItemId||null, fileId: fileId||null }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not sign'); return; }
      setMsg(`Signed: ${documentTitle}`);
      await load();
    } catch (e:any) { setErr(e.message || 'Network error'); }
    finally { setBusy(null); }
  }

  const mySigned = new Set(sigs.filter(s => s.userId === myUserId).map(s => `${s.registerItemId||''}|${s.documentTitle}`));

  const docsToSign = items.length > 0 ? items.map(i => ({ id: i.id, title: i.title, category: i.category, status: i.status, registerItemId: i.id, fileId: i.fileId })) : [
    { id:'ack', title:'Company Policies & Confidentiality Acknowledgement', category:'General', status:'REQUIRED', registerItemId:null as any, fileId:null as any }
  ];

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="font-semibold">Digital signature</h2>
        <p className="text-sm text-slate-600 mt-1">Type your full legal name below, then sign each required document. Your name, time, and record will be saved.</p>
        {err && <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded p-2 mt-3">{err}</div>}
        {msg && <div className="text-sm text-green-800 bg-green-50 border border-green-100 rounded p-2 mt-3">{msg}</div>}
        <div className="mt-4 max-w-md">
          <label className="label">Full name (digital signature)</label>
          <input className="input" value={name} onChange={(e)=>setName(e.target.value)} placeholder="Type your full name" />
          <p className="text-xs text-slate-500 mt-1">By signing, you confirm you have read and agree to the document.</p>
        </div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold">Documents to sign</h2>
        <div className="overflow-x-auto mt-3">
          <table className="table">
            <thead><tr><th>Document</th><th>Category</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {docsToSign.map((d) => {
                const key = `${d.registerItemId||''}|${d.title}`;
                const mine = sigs.find(s => s.userId === myUserId && s.registerItemId === (d.registerItemId||null) && s.documentTitle === d.title);
                const alreadySigned = !!mine || mySigned.has(key);
                return (
                  <tr key={d.id}>
                    <td className="font-medium">{d.title}</td>
                    <td className="text-sm text-slate-600">{d.category}</td>
                    <td>{d.status === 'NOT_APPLICABLE' ? <span className="badge badge-muted">Not applicable</span> : (alreadySigned ? <span className="badge badge-success">Signed</span> : <span className="badge badge-warn">Needed</span>)}</td>
                    <td>
                      {d.status === 'NOT_APPLICABLE' ? (
                        <span className="text-xs text-slate-500">Not applicable</span>
                      ) : alreadySigned ? (
                        <span className="text-xs text-slate-500">Signed {mine?.signedAt ? new Date(mine.signedAt).toLocaleString() : ''}</span>
                      ) : (
                        <button className="btn-primary text-xs" disabled={busy===d.title} onClick={()=>sign(d.title, d.registerItemId, d.fileId)}>{busy===d.title ? 'Signing...' : 'Sign digitally'}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {isAdmin && (
        <div className="card p-5">
          <h2 className="font-semibold">Signature records (all employees)</h2>
          <p className="text-sm text-slate-600 mt-1">Digital signature audit trail.</p>
          <div className="overflow-x-auto mt-3">
            <table className="table">
              <thead><tr><th>Signed at</th><th>Employee</th><th>Email</th><th>Document</th><th>Typed signature</th></tr></thead>
              <tbody>
                {sigs.length === 0 && <tr><td colSpan={5} className="text-sm text-slate-500">No signatures yet.</td></tr>}
                {sigs.map(s => (
                  <tr key={s.id}>
                    <td className="text-sm">{new Date(s.signedAt).toLocaleString()}</td>
                    <td className="text-sm">{s.fullName}</td>
                    <td className="text-sm text-slate-600">{s.email || '-'}</td>
                    <td className="text-sm">{s.documentTitle}</td>
                    <td className="font-medium">{s.fullName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
