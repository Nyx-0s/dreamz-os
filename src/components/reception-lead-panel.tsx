'use client';
import { useEffect, useState } from 'react';

const LANGUAGES = ['', 'IELTS', 'PTE', 'German', 'French', 'Spanish', 'Japanese', 'English'];
const LEVELS = ['', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'];
const VERTICALS = ['IMMIGRATION', 'ACADEMY', 'MBBS', 'EDUCATION', 'INFRA', 'FOUNDATION', 'GENERAL'];

const empty = { firstName: '', lastName: '', phone: '', email: '', vertical: 'IMMIGRATION', targetLanguage: '', languageLevel: '', status: 'NEW', feeReceivedAmount: '', notes: '' };

/** Reception quick lead entry: language / level (e.g. B2 German), fee received and lead status in one place. */
export function ReceptionLeadPanel({ onCreated }: { onCreated?: () => void }) {
  const [visible, setVisible] = useState(false);
  const [form, setForm] = useState({ ...empty });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/auth/session').then((r) => (r.ok ? r.json() : null)).then((j) => {
      const roles: string[] = j?.user?.roles || [];
      setVisible(roles.includes('Reception'));
    }).catch(() => {});
  }, []);

  if (!visible) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('');
    setBusy(true);
    try {
      const payload: any = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim() || undefined,
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        vertical: form.vertical,
        targetLanguage: form.targetLanguage || undefined,
        languageLevel: form.languageLevel || undefined,
        feeReceivedAmount: form.feeReceivedAmount !== '' ? Number(form.feeReceivedAmount) : undefined,
        notes: form.notes.trim() || undefined,
        sourceName: 'Reception',
      };
      const res = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not create lead'); return; }
      const id = d.lead?.id;
      if (id && form.status !== 'NEW') {
        await fetch(`/api/leads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: form.status }) });
      }
      setMsg('Lead created');
      setForm({ ...empty });
      onCreated?.();
    } finally { setBusy(false); }
  }

  return (
    <div className="card p-5 border-2 border-[#7a1f2d]/20 bg-[#fbfaf4]">
      <h2 className="font-semibold mb-1">Reception — lead entry</h2>
      <p className="text-xs text-slate-500 mb-4">Create the lead with its language level (for example B2 German or A1 French), the fee received and the current status.</p>
      {err && <div className="text-sm text-red-600 mb-2">{err}</div>}
      {msg && <div className="text-sm text-green-700 mb-2">{msg}</div>}
      <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div><label className="label">First name *</label><input className="input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required /></div>
        <div><label className="label">Last name</label><input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
        <div><label className="label">Phone *</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required /></div>
        <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <div><label className="label">Vertical</label><select className="input" value={form.vertical} onChange={(e) => setForm({ ...form, vertical: e.target.value })}>{VERTICALS.map((v) => <option key={v} value={v}>{v}</option>)}</select></div>
        <div><label className="label">Language</label><select className="input" value={form.targetLanguage} onChange={(e) => setForm({ ...form, targetLanguage: e.target.value })}>{LANGUAGES.map((l) => <option key={l} value={l}>{l || '—'}</option>)}</select></div>
        <div><label className="label">Level</label><select className="input" value={form.languageLevel} onChange={(e) => setForm({ ...form, languageLevel: e.target.value })}>{LEVELS.map((l) => <option key={l} value={l}>{l || '—'}</option>)}</select></div>
        <div><label className="label">Lead status</label><select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
        <div><label className="label">Fee received (INR)</label><input className="input" type="number" min="0" value={form.feeReceivedAmount} onChange={(e) => setForm({ ...form, feeReceivedAmount: e.target.value })} /></div>
        <div className="md:col-span-3"><label className="label">Notes</label><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        <div className="md:col-span-4"><button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create reception lead'}</button></div>
      </form>
    </div>
  );
}
