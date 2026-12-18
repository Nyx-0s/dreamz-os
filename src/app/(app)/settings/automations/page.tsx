'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

type Rule = {
  id: string; name: string; description: string; trigger: string; enabled: boolean;
  requireApproval?: boolean; config?: Record<string, any>; lastRunAt?: string | null;
};
type RunResult = { ruleId: string; matched?: number; actions?: number; dryRun?: boolean; skipped?: boolean; reason?: string; error?: string };
type RunResponse = { ranAt?: string; results?: RunResult[] };

const CONFIG_LABELS: Record<string, string> = {
  daysOverdue: 'Days past due before reminding',
  staleDays: 'Days with no update before alerting',
  message: 'WhatsApp message ({name}, {service} are filled in)',
  templateName: 'Approved WhatsApp template name (blank = plain text)',
  templateLang: 'Template language code',
};

function timeLabel(iso?: string | null) {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function StatusBadge({ r, dryRun }: { r: RunResult; dryRun: boolean }) {
  if (r.error) return <span className="badge badge-danger">Error</span>;
  if (r.skipped) return <span className="badge badge-warn">Skipped</span>;
  if (dryRun || r.dryRun) return <span className="badge badge-info">Dry run</span>;
  return <span className="badge badge-success">Done</span>;
}

export default function AutomationsPage() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [running, setRunning] = useState<string | null>(null); // ruleId | 'all' | 'all-dry' | 'all-approved'
  const [result, setResult] = useState<{ key: string; dryRun: boolean; at: string; data: RunResponse } | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [configDraft, setConfigDraft] = useState<Record<string, Record<string, string>>>({});

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setLoadError('');
    try {
      const [rRes, lRes] = await Promise.all([fetch('/api/automations/rules', { cache: 'no-store' }), fetch('/api/automations/logs?take=20', { cache: 'no-store' })]);
      const r = rRes.ok ? await rRes.json() : null;
      const l = lRes.ok ? await lRes.json() : { logs: [] };
      if (!rRes.ok) { setLoadError(r?.error || 'Could not load automation rules.'); setRules([]); }
      else {
        const list: Rule[] = r.rules || [];
        setRules(list);
        setConfigDraft((prev) => {
          const next: Record<string, Record<string, string>> = {};
          for (const rule of list) {
            const base: Record<string, string> = {};
            for (const [k, v] of Object.entries(rule.config || {})) if (typeof v === 'number' || typeof v === 'string') base[k] = String(v);
            next[rule.id] = prev[rule.id] ? { ...base, ...prev[rule.id] } : base;
          }
          return next;
        });
      }
      setLogs(l.logs || []);
    } catch {
      if (!quiet) setLoadError('Could not load automation rules. Check your connection and try again.');
    }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(key: string, opts: { dryRun?: boolean; approved?: boolean; ruleIds?: string[] }) {
    setErr(''); setMsg(''); setRunning(key);
    try {
      const res = await fetch('/api/automations/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dryRun: !!opts.dryRun, approved: !!opts.approved, ruleIds: opts.ruleIds }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Automation run failed'); return; }
      setResult({ key, dryRun: !!opts.dryRun, at: d.ranAt || new Date().toISOString(), data: d });
      const res2 = d.results || [];
      const acted = res2.filter((x: RunResult) => !x.skipped && !x.error).length;
      setMsg(`${opts.dryRun ? 'Dry run' : 'Run'} finished: ${acted} rule${acted === 1 ? '' : 's'} executed, ${res2.length - acted} skipped or failed.`);
      await load(true);
    } catch {
      setErr('Automation run failed. Check your connection and try again.');
    } finally { setRunning(null); }
  }

  async function patchRule(ruleId: string, patch: Record<string, any>, okMsg: string) {
    setErr(''); setMsg('');
    try {
      const res = await fetch('/api/automations/rules', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ruleId, ...patch }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Update failed'); return; }
      setMsg(okMsg);
      await load(true);
    } catch { setErr('Update failed. Check your connection.'); }
  }

  function saveConfig(rule: Rule) {
    const draft = configDraft[rule.id] || {};
    const config: Record<string, any> = { ...(rule.config || {}) };
    for (const [k, v] of Object.entries(draft)) {
      const original = (rule.config || {})[k];
      if (typeof original === 'string') {
        if (String(v).length > 2000) { setErr(`${CONFIG_LABELS[k] || k}: keep it under 2000 characters.`); return; }
        config[k] = String(v);
        continue;
      }
      const n = Number(v);
      if (v === '' || !Number.isFinite(n) || n < 0 || n > 3650) { setErr(`${CONFIG_LABELS[k] || k}: enter a number between 0 and 3650.`); return; }
      config[k] = Math.round(n);
    }
    patchRule(rule.id, { config }, `Saved settings for “${rule.name}”.`);
  }

  const ruleName = useCallback((id: string) => rules.find((r) => r.id === id)?.name || id, [rules]);
  const resultRows = useMemo(() => result?.data?.results || [], [result]);
  const enabledCount = rules.filter((r) => r.enabled).length;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold">Automation engine</h1>
            {!loading && <span className="badge badge-muted">{enabledCount} of {rules.length} enabled</span>}
          </div>
          <p className="text-sm text-slate-500 max-w-3xl">Scheduled reminders that create in-app notifications for follow-ups, tasks, stale leads, pending leave/refunds and unpaid charges. Rules set to <span className="font-medium">Approval required</span> are skipped by the scheduler and normal runs until you approve them. Changes are saved immediately and every run is recorded.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link href="/settings" className="btn-secondary text-sm">← Settings</Link>
          <button type="button" className="btn-secondary text-sm" disabled={!!running || loading} onClick={() => run('all-dry', { dryRun: true })}>{running === 'all-dry' ? 'Checking…' : 'Dry run all'}</button>
          <button type="button" className="btn-secondary text-sm" disabled={!!running || loading} onClick={() => run('all', { approved: false })}>{running === 'all' ? 'Running…' : 'Run all now'}</button>
          <button type="button" className="btn-primary text-sm" disabled={!!running || loading} onClick={() => run('all-approved', { approved: true })}>{running === 'all-approved' ? 'Running…' : 'Run all — approved'}</button>
        </div>
      </div>

      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" role="alert">{err}</div>}
      {msg && <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg p-3">{msg}</div>}

      {result && (
        <div className="card p-5 border-2 border-[#141414]/10 bg-[#fbfaf4]">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <h2 className="font-semibold">Last run result {result.dryRun && <span className="badge badge-info ml-1">dry run — nothing was sent</span>}</h2>
            <span className="text-xs text-slate-500">{timeLabel(result.at)}</span>
          </div>
          {resultRows.length === 0 && <div className="text-sm text-slate-500">No rules were evaluated (all disabled or none matched the selection).</div>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {resultRows.map((r) => (
              <div key={r.ruleId} className="rounded-xl border border-[#e3e5dc] bg-white p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium">{ruleName(r.ruleId)}</div>
                  <StatusBadge r={r} dryRun={result.dryRun} />
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {r.error ? `Error: ${r.error}`
                    : r.skipped ? `Skipped — ${r.reason || 'not run'}`
                    : `${r.matched ?? 0} item${(r.matched ?? 0) === 1 ? '' : 's'} matched · ${r.actions ?? 0} action${(r.actions ?? 0) === 1 ? '' : 's'} ${result.dryRun ? 'would be taken' : 'taken'}${(r as any).detail ? ` — ${(r as any).detail}` : ''}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && rules.length === 0 && (
        <div className="card p-5">
          <div className="text-sm text-slate-500 mb-3">Loading automation rules…</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-xl border border-[#eceee6] bg-[#faf9f4] animate-pulse" />)}
          </div>
        </div>
      )}
      {loadError && !loading && <div className="card p-5 text-sm text-red-700">{loadError}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {rules.map((rule) => {
          const numericKeys = Object.keys(rule.config || {}).filter((k) => typeof (rule.config || {})[k] === 'number');
          const textKeys = Object.keys(rule.config || {}).filter((k) => typeof (rule.config || {})[k] === 'string');
          const busy = !!running;
          return (
            <div key={rule.id} className={`card p-5 flex flex-col gap-3 ${rule.enabled ? '' : 'opacity-80'}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{rule.name}</div>
                  <div className="text-[11px] font-mono text-slate-400">{rule.id} · {rule.trigger}</div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={`badge ${rule.enabled ? 'badge-success' : 'badge-muted'}`}>{rule.enabled ? 'Enabled' : 'Disabled'}</span>
                  {rule.requireApproval && <span className="badge badge-warn">Approval required</span>}
                </div>
              </div>
              <p className="text-sm text-slate-600">{rule.description}</p>

              {(numericKeys.length > 0 || textKeys.length > 0) && (
                <div className="flex flex-wrap items-end gap-2">
                  {textKeys.map((k) => (
                    <label key={k} className="text-xs text-slate-500">
                      <div className="mb-1">{CONFIG_LABELS[k] || k}</div>
                      <input
                        className={`input py-1.5 ${k === 'message' ? 'w-full min-w-[16rem] sm:w-80' : 'w-48'}`}
                        type="text"
                        maxLength={k === 'message' ? 1000 : 120}
                        value={configDraft[rule.id]?.[k] ?? String(rule.config?.[k] ?? '')}
                        onChange={(e) => setConfigDraft((d) => ({ ...d, [rule.id]: { ...(d[rule.id] || {}), [k]: e.target.value } }))}
                        aria-label={`${rule.name}: ${CONFIG_LABELS[k] || k}`}
                      />
                    </label>
                  ))}
                  {numericKeys.map((k) => (
                    <label key={k} className="text-xs text-slate-500">
                      <div className="mb-1">{CONFIG_LABELS[k] || k}</div>
                      <input
                        className="input w-28 py-1.5"
                        type="number" min={0} max={3650}
                        value={configDraft[rule.id]?.[k] ?? String(rule.config?.[k] ?? '')}
                        onChange={(e) => setConfigDraft((d) => ({ ...d, [rule.id]: { ...(d[rule.id] || {}), [k]: e.target.value } }))}
                        aria-label={`${rule.name}: ${CONFIG_LABELS[k] || k}`}
                      />
                    </label>
                  ))}
                  <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => saveConfig(rule)}>Save settings</button>
                </div>
              )}

              <div className="text-xs text-slate-500">Last run: {timeLabel(rule.lastRunAt)}</div>

              <div className="flex flex-wrap gap-2 mt-auto">
                {rule.requireApproval ? (
                  <button type="button" className="btn-primary text-xs" disabled={busy || !rule.enabled} onClick={() => run(rule.id, { approved: true, ruleIds: [rule.id] })}>{running === rule.id ? 'Running…' : 'Approve & run'}</button>
                ) : (
                  <button type="button" className="btn-primary text-xs" disabled={busy || !rule.enabled} onClick={() => run(rule.id, { approved: false, ruleIds: [rule.id] })}>{running === rule.id ? 'Running…' : 'Run now'}</button>
                )}
                <button type="button" className="btn-secondary text-xs" disabled={busy || !rule.enabled} onClick={() => run('dry-' + rule.id, { dryRun: true, ruleIds: [rule.id] })}>{running === 'dry-' + rule.id ? 'Checking…' : 'Dry run'}</button>
                <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => patchRule(rule.id, { enabled: !rule.enabled }, `“${rule.name}” ${rule.enabled ? 'disabled' : 'enabled'}.`)}>{rule.enabled ? 'Disable' : 'Enable'}</button>
                <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => patchRule(rule.id, { requireApproval: !rule.requireApproval }, `“${rule.name}”: approval ${rule.requireApproval ? 'no longer required' : 'now required'}.`)}>{rule.requireApproval ? 'Remove approval requirement' : 'Require approval'}</button>
              </div>
            </div>
          );
        })}
        {!loading && !loadError && rules.length === 0 && (
          <div className="card p-5 text-sm text-slate-500">No automation rules are available to your account (manager or settings permission required).</div>
        )}
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Execution history</h2>
        <div className="space-y-2">
          {logs.map((l: any) => (
            <div key={l.id} className="border border-[#eceee6] rounded-xl p-3 text-sm flex items-start justify-between gap-3 flex-wrap">
              <div>
                <div className="font-medium">{l.summary || l.action}</div>
                <div className="text-xs text-slate-500 mt-0.5">{l.entityType || 'Automation'}{l.after?.ruleId ? ` · rule ${ruleName(String(l.after.ruleId))}` : ''}</div>
              </div>
              <div className="text-xs text-slate-500 whitespace-nowrap">{new Date(l.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
            </div>
          ))}
          {logs.length === 0 && <div className="text-sm text-slate-500">No automation runs yet. Use “Dry run all” to preview what would happen without sending anything.</div>}
        </div>
      </div>
    </div>
  );
}
