'use client';
import { useEffect, useState } from 'react';

export default function MessagesPage() {
  const [box, setBox] = useState<'inbox'|'sent'>('inbox');
  const [messages, setMessages] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [recipientId, setRecipientId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    const [m,u] = await Promise.all([
      fetch('/api/messages?box='+box).then(r=>r.json()).catch(()=>({messages:[]})),
      fetch('/api/users/options').then(r=>r.json()).catch(()=>({users:[]})),
    ]);
    setMessages(m.messages||[]); setUsers(u.users||[]);
  }
  useEffect(()=>{ load(); }, [box]);

  async function send(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setNotice('');
    const res = await fetch('/api/messages', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ recipientId, subject: subject||undefined, body }) });
    const d = await res.json().catch(()=>({}));
    if (!res.ok) { setErr(d.error || 'Failed'); return; }
    setBody(''); setSubject(''); setNotice('Message sent.'); setBox('sent'); load();
  }

  async function markRead(id:string) {
    await fetch('/api/messages/'+id, { method:'PATCH' });
    load();
  }

  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold">Internal Messages</h1><p className="text-sm text-slate-500">Simple internal messaging for staff/management.</p></div>
    {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
    {notice && <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded p-2">{notice}</div>}

    <div className="card p-5">
      <h2 className="font-semibold mb-3">Send message</h2>
      <form onSubmit={send} className="space-y-3">
        <label className="block"><div className="passport-field-label">TO</div>
          <select className="passport-input w-full" value={recipientId} onChange={e=>setRecipientId(e.target.value)} required>
            <option value="">Select user...</option>
            {users.map((u:any)=><option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
          </select>
        </label>
        <label className="block"><div className="passport-field-label">SUBJECT (optional)</div><input className="passport-input w-full" value={subject} onChange={e=>setSubject(e.target.value)} /></label>
        <label className="block"><div className="passport-field-label">MESSAGE</div><textarea className="passport-input w-full" rows={4} value={body} onChange={e=>setBody(e.target.value)} required /></label>
        <button className="passport-btn">Send</button>
      </form>
    </div>

    <div className="card p-5">
      <div className="flex gap-2 mb-3">
        <button className={box==='inbox'?'passport-btn':'passport-btn-secondary'} onClick={()=>setBox('inbox')}>Inbox</button>
        <button className={box==='sent'?'passport-btn':'passport-btn-secondary'} onClick={()=>setBox('sent')}>Sent</button>
      </div>
      <div className="space-y-2">
        {messages.map((m:any)=>(
          <div key={m.id} className="border rounded p-3 text-sm bg-white">
            <div className="flex justify-between gap-3"><div className="font-medium">{m.subject || '(no subject)'}</div><div className="text-xs text-slate-500">{new Date(m.createdAt).toLocaleString()}</div></div>
            <div className="text-xs text-slate-500 mt-1">{box==='inbox' ? `From: ${m.sender?.name||''} (${m.sender?.email||''})` : `To: ${m.recipient?.name||''} (${m.recipient?.email||''})`}</div>
            <div className="mt-2 whitespace-pre-wrap">{m.body}</div>
            {box==='inbox' && !m.readAt && <button className="mt-2 text-xs underline text-[#7a1f2d]" onClick={()=>markRead(m.id)}>Mark read</button>}
            {box==='inbox' && m.readAt && <div className="mt-2 text-xs text-emerald-700">Read</div>}
          </div>
        ))}
        {messages.length===0 && <div className="text-sm text-slate-500">No messages.</div>}
      </div>
    </div>
  </div>;
}
