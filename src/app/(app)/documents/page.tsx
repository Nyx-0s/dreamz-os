'use client';
import { useEffect, useState } from 'react';
import { DOCUMENT_ROOT, DOCUMENT_TREE } from '@/lib/document-folders';

export default function DocumentsPage() {
  const [docs, setDocs] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [people, setPeople] = useState<any[]>([]);
  const [msg,setMsg]=useState(''); const [err,setErr]=useState('');
  const [form,setForm]=useState({ title:'', sensitivity:'NORMAL', caseId:'', personId:'', domain:'', subDomain:'' });
  const [file,setFile]=useState<File|null>(null);
  const [loading,setLoading]=useState(true);

  async function load(){
    setLoading(true);
    const [d,c,p] = await Promise.all([fetch('/api/documents').then(r=>r.json()).catch(()=>({documents:[]})), fetch('/api/cases').then(r=>r.json()).catch(()=>({cases:[]})), fetch('/api/people').then(r=>r.json()).catch(()=>({people:[]}))]);
    setDocs(d.documents||[]); setCases(c.cases||[]); setPeople(p.people||[]);
    setLoading(false);
  }
  useEffect(()=>{load();},[]);

  async function upload(e: React.FormEvent){
    e.preventDefault(); setErr(''); setMsg('');
    if(!file) { setErr('Choose a file'); return; }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', form.title);
    fd.append('sensitivity', form.sensitivity);
    if(form.caseId) fd.append('caseId', form.caseId);
    if(form.personId) fd.append('personId', form.personId);
    if(form.domain) fd.append('domain', form.domain);
    if(form.domain && form.subDomain) fd.append('subDomain', form.subDomain);
    const res = await fetch('/api/documents/upload', { method:'POST', body: fd });
    const data = await res.json();
    if(!res.ok){ setErr(data.error || 'Upload failed'); return; }
    setMsg('Document uploaded (private storage).'); setForm({ title:'', sensitivity:'NORMAL', caseId:'', personId:'', domain:'', subDomain:'' }); setFile(null);
    (document.getElementById('doc-file') as HTMLInputElement | null)?.value && ((document.getElementById('doc-file') as HTMLInputElement).value='');
    await load();
  }

  async function download(id:string){
    const res = await fetch(`/api/documents/${id}/download`);
    if(!res.ok){ const d = await res.json().catch(()=>({error:'Download failed'})); setErr(d.error||'Download failed'); return; }
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const match = cd.match(/filename="(.+)"/);
    const name = match?.[1] || 'document';
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setMsg('Download logged.'); await load();
  }

  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold">Documents</h1><p className="text-sm text-slate-500">Private document storage with RBAC, MIME/size validation, entity linking, and access audit logs. No public URLs.</p></div>
    {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
    {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}

    <div className="card p-5">
      <h2 className="font-semibold mb-3">Upload document</h2>
      <form onSubmit={upload} className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div><label className="label">Title *</label><input className="input" value={form.title} onChange={e=>setForm({...form,title:e.target.value})} required /></div>
        <div><label className="label">Sensitivity</label><select className="input" value={form.sensitivity} onChange={e=>setForm({...form,sensitivity:e.target.value})}><option value="NORMAL">NORMAL</option><option value="SENSITIVE">SENSITIVE</option></select></div>
        <div><label className="label">Folder (auto-filed in Drive)</label><select className="input" value={form.domain} onChange={e=>setForm({...form,domain:e.target.value,subDomain:''})}><option value="">{DOCUMENT_ROOT} (root)</option>{DOCUMENT_TREE.map(d=><option key={d.name} value={d.name}>{d.name}</option>)}</select></div>
        {(() => { const dom = DOCUMENT_TREE.find(d=>d.name===form.domain); return dom?.children?.length ? (
          <div><label className="label">Sub-folder</label><select className="input" value={form.subDomain} onChange={e=>setForm({...form,subDomain:e.target.value})}><option value="">— {dom.name} (top level)</option>{dom.children.map(c=><option key={c} value={c}>{c}</option>)}</select></div>
        ) : null; })()}
        <div><label className="label">Link to case (optional)</label><select className="input" value={form.caseId} onChange={e=>setForm({...form,caseId:e.target.value})}><option value="">None</option>{cases.map((c:any)=><option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
        <div><label className="label">Link to person (optional)</label><select className="input" value={form.personId} onChange={e=>setForm({...form,personId:e.target.value})}><option value="">None</option>{people.map((p:any)=><option key={p.id} value={p.id}>{p.firstName} {p.lastName||''}</option>)}</select></div>
        <div className="md:col-span-2"><label className="label">File * (PDF/JPG/PNG/WEBP/TXT/DOCX, max 10MB)</label><input id="doc-file" className="input" type="file" onChange={e=>setFile(e.target.files?.[0]||null)} required /></div>
        <div className="md:col-span-2"><button className="btn-primary" type="submit">Upload privately</button></div>
      </form>
    </div>

    <div className="card p-5">
      <div className="flex items-center justify-between mb-3"><h2 className="font-semibold">Documents ({docs.length})</h2><button className="btn-secondary" onClick={load}>Refresh</button></div>
      {loading ? <div className="text-sm text-slate-500">Loading...</div> : <div className="overflow-x-auto"><table className="table"><thead><tr><th>Title</th><th>File</th><th>Folder</th><th>Sensitivity</th><th>Links</th><th>Access logs</th><th>Created</th><th>Action</th></tr></thead><tbody>
        {docs.map((d:any)=>(<tr key={d.id}><td className="font-medium">{d.title}</td><td>{d.fileName}</td><td className="text-xs text-slate-600">{d.folder || '—'}</td><td>{d.sensitivity}</td><td>{d.links?.length||0}</td><td>{d._count?.accessLogs||0}</td><td>{new Date(d.createdAt).toLocaleDateString()}</td><td><button className="text-sm text-brand-700 hover:underline" onClick={()=>download(d.id)}>Download</button></td></tr>))}
        {docs.length===0 && <tr><td colSpan={8} className="py-4 text-slate-500">No documents yet.</td></tr>}
      </tbody></table></div>}
    </div>
  </div>;
}
