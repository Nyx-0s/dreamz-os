'use client';
import { useCallback, useEffect, useState } from 'react';

type Status = {
  meta: { verifyToken: boolean; appSecret: boolean; pageAccessToken: boolean };
  google: { leadFormKey: boolean };
  whatsapp: { configured: boolean; token: boolean; phoneNumberId: boolean };
  aiCall: { configured: boolean; providerUrl: boolean; apiKey: boolean; webhookSecret: boolean };
  defaultVertical: string;
  defaultOwnerEmailSet: boolean;
};
type Data = {
  status: Status;
  urls: { meta: string; google: string; aiCallCallback: string };
  events: any[];
  aiCalls: any[];
};

function Flag({ ok, label, env }: { ok: boolean; label: string; env: string }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${ok ? 'text-green-700 bg-green-50 border-green-200' : 'text-amber-800 bg-amber-50 border-amber-200'}`} aria-label={ok ? 'set' : 'missing'}>{ok ? '✓' : '✗'}</span>
      <span>
        <span className={ok ? '' : 'text-amber-900'}>{label}</span>
        <span className="text-xs text-slate-500"> — server variable <code className="font-mono">{env}</code> {ok ? 'is set' : 'is not set yet'}</span>
      </span>
    </li>
  );
}

function statusBadge(s: string) {
  const v = String(s || '').toUpperCase();
  if (v === 'IMPORTED' || v === 'COMPLETED' || v === 'DISPATCHED') return 'badge-success';
  if (v === 'DUPLICATE') return 'badge-muted';
  if (v === 'FAILED') return 'badge-danger';
  if (v === 'NEEDS_CREDENTIALS' || v === 'NOT_CONFIGURED' || v === 'PENDING' || v === 'QUEUED') return 'badge-warn';
  return 'badge-info';
}
const pretty = (s: string) => String(s || '').replace(/_/g, ' ').toLowerCase();

export function LeadIntakeManager() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const res = await fetch('/api/integrations/leads', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not load lead intake status'); return; }
      setData(d);
    } catch { setErr('Could not load lead intake status'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading && !data) return <div className="card p-5"><div className="text-sm text-slate-500">Loading lead intake…</div></div>;
  if (err && !data) return <div className="card p-5 text-sm text-red-700">{err}</div>;
  if (!data) return null;
  const st = data.status;

  return (
    <div className="card p-5 space-y-5" aria-label="Lead intake from Meta and Google">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold">Lead intake — Meta &amp; Google</h2>
          <p className="text-sm text-slate-500 max-w-3xl">
            Paste these webhook URLs into Meta Lead Ads (Facebook/Instagram) and Google Ads lead forms. Every submitted form lands in Leads (unassigned, or assigned to the default owner) and immediately triggers the enabled <strong>New lead → WhatsApp</strong> and <strong>New lead → AI qualification call</strong> rules in the Automation engine. Credentials are server variables — they are never shown here.
          </p>
        </div>
        <button type="button" className="btn-secondary text-xs" onClick={load} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</button>
      </div>

      <div className="flex flex-wrap gap-2">
        <span className={`badge ${st.meta.appSecret && st.meta.verifyToken ? 'badge-success' : 'badge-warn'}`}>Meta Lead Ads: {st.meta.appSecret && st.meta.verifyToken ? 'ready' : 'setup pending'}</span>
        <span className={`badge ${st.google.leadFormKey ? 'badge-success' : 'badge-warn'}`}>Google Ads lead forms: {st.google.leadFormKey ? 'ready' : 'setup pending'}</span>
        <span className={`badge ${st.whatsapp.configured ? 'badge-success' : 'badge-warn'}`}>WhatsApp sending: {st.whatsapp.configured ? 'ready' : 'not configured'}</span>
        <span className={`badge ${st.aiCall.configured && st.aiCall.webhookSecret ? 'badge-success' : 'badge-warn'}`}>AI calls: {st.aiCall.configured && st.aiCall.webhookSecret ? 'ready' : 'not configured'}</span>
        <span className="badge badge-muted">Incoming leads: {st.defaultVertical}</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#e6e8df] p-4 space-y-3">
          <div className="font-semibold">Meta Lead Ads</div>
          <label className="block text-xs text-slate-500">Callback URL (Meta App → Webhooks → Page → <code className="font-mono">leadgen</code>)
            <input className="input mt-1 font-mono text-xs" readOnly value={data.urls.meta} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <ul className="space-y-2">
            <Flag ok={st.meta.verifyToken} label="Webhook verification token" env="META_VERIFY_TOKEN" />
            <Flag ok={st.meta.appSecret} label="App secret (signature check of every delivery)" env="META_APP_SECRET" />
            <Flag ok={st.meta.pageAccessToken} label="Page access token (fetches the answers for each leadgen_id)" env="META_PAGE_ACCESS_TOKEN" />
          </ul>
          <p className="text-xs text-slate-500">Without the page token, deliveries are still received and listed below as “needs credentials”, but the lead cannot be created until the token is added.</p>
        </div>

        <div className="rounded-xl border border-[#e6e8df] p-4 space-y-3">
          <div className="font-semibold">Google Ads lead forms</div>
          <label className="block text-xs text-slate-500">Webhook URL (Google Ads → Lead form assets → Data privacy &amp; webhook)
            <input className="input mt-1 font-mono text-xs" readOnly value={data.urls.google} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <ul className="space-y-2">
            <Flag ok={st.google.leadFormKey} label="Lead form key (must match the “Google key” Google Ads shows you)" env="GOOGLE_ADS_LEAD_FORM_KEY" />
          </ul>
          <p className="text-xs text-slate-500">Google sends name, phone, email and the answers in its standard fields; the form must include at least a phone number or an email.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#e6e8df] p-4 space-y-2">
          <div className="font-semibold text-sm">WhatsApp message on new lead</div>
          <ul className="space-y-2">
            <Flag ok={st.whatsapp.token} label="Official WhatsApp Business Platform token" env="WHATSAPP_TOKEN" />
            <Flag ok={st.whatsapp.phoneNumberId} label="WhatsApp phone number ID" env="WHATSAPP_PHONE_NUMBER_ID" />
          </ul>
          <p className="text-xs text-slate-500">Turn on “New lead → WhatsApp message” in the Automation engine and edit the message there. A plain message only delivers inside WhatsApp&apos;s 24-hour service window; for a first message to a new lead, set an approved template name in the rule.</p>
        </div>
        <div className="rounded-xl border border-[#e6e8df] p-4 space-y-2">
          <div className="font-semibold text-sm">AI qualification call</div>
          <ul className="space-y-2">
            <Flag ok={st.aiCall.providerUrl} label="AI-calling provider URL (receives the call request)" env="AI_CALL_PROVIDER_URL" />
            <Flag ok={st.aiCall.apiKey} label="Provider API key" env="AI_CALL_API_KEY" />
            <Flag ok={st.aiCall.webhookSecret} label="Callback secret (provider posts the result back here)" env="AI_CALL_WEBHOOK_SECRET" />
          </ul>
          <label className="block text-xs text-slate-500">Result callback URL (sent to the provider with each request)
            <input className="input mt-1 font-mono text-xs" readOnly value={data.urls.aiCallCallback} onFocus={(e) => e.currentTarget.select()} />
          </label>
          <p className="text-xs text-slate-500">Turn on “New lead → AI qualification call” in the Automation engine. Results (summary, requirements, intent, score, recording link, qualified yes/no) appear on the lead; a qualified lead is moved to QUALIFIED.</p>
        </div>
      </div>

      <div>
        <h3 className="font-semibold text-sm mb-2">Recent form submissions</h3>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>When</th><th>Provider</th><th>Status</th><th>Detail</th><th>Lead</th></tr></thead><tbody>
          {data.events.map((e: any) => (
            <tr key={e.id}>
              <td className="whitespace-nowrap text-xs">{new Date(e.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
              <td className="text-xs"><span className="badge badge-muted">{e.provider}</span></td>
              <td><span className={`badge ${statusBadge(e.status)}`}>{pretty(e.status)}</span></td>
              <td className="text-xs text-slate-600 max-w-md">{e.detail || '-'}</td>
              <td className="text-xs">{e.lead?.id ? <a className="text-brand-700 hover:underline" href={`/leads/${e.lead.id}`}>{`${e.lead.person?.firstName || ''} ${e.lead.person?.lastName || ''}`.trim() || 'Open lead'}</a> : '-'}</td>
            </tr>
          ))}
          {data.events.length === 0 && <tr><td colSpan={5} className="text-sm text-slate-500 py-4">No submissions received yet.</td></tr>}
        </tbody></table></div>
      </div>

      <div>
        <h3 className="font-semibold text-sm mb-2">Recent AI qualification calls</h3>
        <div className="overflow-x-auto"><table className="table"><thead><tr><th>When</th><th>Lead</th><th>Status</th><th>Intent / score</th><th>Qualified</th><th>Recording</th></tr></thead><tbody>
          {data.aiCalls.map((c: any) => (
            <tr key={c.id}>
              <td className="whitespace-nowrap text-xs">{new Date(c.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
              <td className="text-xs">{c.lead?.id ? <a className="text-brand-700 hover:underline" href={`/leads/${c.lead.id}`}>{`${c.lead.person?.firstName || ''} ${c.lead.person?.lastName || ''}`.trim() || 'Open lead'}</a> : '-'}</td>
              <td><span className={`badge ${statusBadge(c.status)}`}>{pretty(c.status)}</span>{c.error && c.status !== 'COMPLETED' ? <div className="text-[11px] text-slate-500 mt-1 max-w-xs">{c.error}</div> : null}</td>
              <td className="text-xs">{c.intent || '—'}{c.score != null ? ` · ${c.score}/100` : ''}</td>
              <td className="text-xs">{c.qualified === true ? <span className="badge badge-success">Qualified</span> : c.qualified === false ? <span className="badge badge-muted">Not qualified</span> : '—'}</td>
              <td className="text-xs">{c.recordingUrl ? <a className="text-brand-700 hover:underline" href={c.recordingUrl} target="_blank" rel="noopener noreferrer">Play</a> : '—'}</td>
            </tr>
          ))}
          {data.aiCalls.length === 0 && <tr><td colSpan={6} className="text-sm text-slate-500 py-4">No AI calls requested yet.</td></tr>}
        </tbody></table></div>
      </div>
    </div>
  );
}
