'use client';

import { useState } from 'react';

interface ReceiptRow {
  id: string;
  platformLeadId: string;
  pageId: string;
  formId: string | null;
  campaignId: string | null;
  adsetId: string | null;
  adId: string | null;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  deadLetteredAt: string | null;
  nextRetryAt: string | null;
  receivedAt: string;
  processedAt: string | null;
  leadId: string | null;
}

interface MetaStatusData {
  configuration: {
    implemented: boolean;
    configured: boolean;
    verifyTokenIndependent: boolean;
    missingEnvKeys: string[];
    envPresence: Record<string, boolean>;
    pageId: string;
    adAccountId: string;
    businessPortfolio: string;
    systemUserName: string;
    systemUserId: string;
    subscriptionField: string;
    graphVersion: string;
    intendedCallbackUrl: string;
    businessVerificationStatus: string;
  };
  lifecycle: {
    implemented: boolean;
    configured: boolean;
    authorized: boolean;
    webhookSubscribed: boolean;
    productionVerified: boolean;
  };
  stats: {
    totalNotifications: number;
    imported: number;
    duplicates: number;
    failed: number;
    requiresReview: number;
    pendingJobs: number;
    deadLettered: number;
  };
  lastWebhookReceivedAt: string | null;
  lastSuccessfulImportAt: string | null;
  recentReceipts: ReceiptRow[];
}

export function MetaLeadAdsPanel({ initial }: { initial: MetaStatusData }) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveReport, setLiveReport] = useState<{
    checkedAt: string;
    authorized: boolean;
    pageAccessible: boolean;
    leadFormsAccessible: boolean;
    adAccountAccessible: boolean;
    webhookSubscribed: boolean;
    grantedPermissions: string[];
    missingPermissions: string[];
    errors: Array<{ area: string; code: string; message: string }>;
  } | null>(null);

  async function refresh() {
    const res = await fetch('/api/integrations/meta/status');
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Failed to refresh status');
    setData(json);
  }

  async function runVerify() {
    setBusy('verify');
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/integrations/meta/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Verification check failed');
      setLiveReport(json.report);
      setMessage(
        json.report.authorized && json.report.webhookSubscribed
          ? 'Live Graph API access and Page leadgen subscription verified.'
          : 'Live check completed. See permission and subscription findings below.',
      );
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check failed');
    } finally {
      setBusy(null);
    }
  }

  async function processQueue() {
    setBusy('process');
    setError(null);
    setMessage(null);
    try {
      const res = await fetch('/api/integrations/meta/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 20 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Queue processing failed');
      setMessage(`Processed ${json.checked} job(s): ${json.imported} imported, ${json.duplicate} duplicate, ${json.failed} failed, ${json.requiresReview} review.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Worker run failed');
    } finally {
      setBusy(null);
    }
  }

  async function retryReceipt(id: string) {
    setBusy(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/integrations/meta/receipts/${id}/retry`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Retry failed');
      setMessage(`Queued manual retry for receipt ${id}.`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Retry failed');
    } finally {
      setBusy(null);
    }
  }

  const lifecycleStages = [
    ['Implemented', data.lifecycle.implemented],
    ['Configured', data.lifecycle.configured],
    ['Authorized', liveReport ? liveReport.authorized : data.lifecycle.authorized],
    ['Webhook Subscribed', liveReport ? liveReport.webhookSubscribed : data.lifecycle.webhookSubscribed],
    ['Production Verified', data.lifecycle.productionVerified],
  ] as const;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Meta Lead Ads Integration</h1>
          <p className="text-sm text-slate-500">
            Durable webhook ingestion pipeline for {data.configuration.businessPortfolio} · Page ID {data.configuration.pageId} · Ad Account {data.configuration.adAccountId} · Graph {data.configuration.graphVersion}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={runVerify} disabled={busy !== null} className="btn-secondary">
            {busy === 'verify' ? 'Checking...' : 'Check live readiness'}
          </button>
          <button type="button" onClick={processQueue} disabled={busy !== null} className="btn-primary">
            {busy === 'process' ? 'Processing...' : 'Process pending jobs'}
          </button>
        </div>
      </div>

      {error && <div className="rounded border border-rose-300 bg-rose-50 px-4 py-2 text-sm text-rose-800">{error}</div>}
      {message && <div className="rounded border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{message}</div>}

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Activation Lifecycle (honest status)</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          {lifecycleStages.map(([label, ok]) => (
            <div key={label} className={`rounded border p-3 ${ok ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
              <div className="font-semibold">{label}</div>
              <div className="mt-1">{ok ? 'YES' : 'PENDING'}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 text-xs text-slate-600">
          Business Verification: <strong>{data.configuration.businessVerificationStatus}</strong> · Intended callback: <code>{data.configuration.intendedCallbackUrl}</code> · Verify token independent: <strong>{data.configuration.verifyTokenIndependent ? 'YES' : 'NO'}</strong>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="card p-4"><div className="text-xs text-slate-500">Total Notifications</div><div className="text-2xl font-bold mt-1">{data.stats.totalNotifications}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Imported Leads</div><div className="text-2xl font-bold mt-1">{data.stats.imported}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Duplicates</div><div className="text-2xl font-bold mt-1">{data.stats.duplicates}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Failed / Dead-lettered</div><div className="text-2xl font-bold mt-1">{data.stats.failed} / {data.stats.deadLettered}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Requires Review</div><div className="text-2xl font-bold mt-1">{data.stats.requiresReview}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Pending Jobs</div><div className="text-2xl font-bold mt-1">{data.stats.pendingJobs}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Last Webhook</div><div className="text-xs font-medium mt-2">{data.lastWebhookReceivedAt ? new Date(data.lastWebhookReceivedAt).toLocaleString() : 'None yet'}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Last Import</div><div className="text-xs font-medium mt-2">{data.lastSuccessfulImportAt ? new Date(data.lastSuccessfulImportAt).toLocaleString() : 'None yet'}</div></div>
      </div>

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Environment Key Readiness (presence only — no secrets displayed)</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
          {Object.entries(data.configuration.envPresence).map(([k, present]) => (
            <div key={k} className="rounded border px-3 py-2 flex items-center justify-between">
              <span className="font-mono text-[11px]">{k}</span>
              <span className={present ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>{present ? 'SET' : 'MISSING'}</span>
            </div>
          ))}
        </div>
      </div>

      {liveReport && (
        <div className="card p-5 text-xs space-y-2">
          <h2 className="font-semibold text-sm">Latest Live Readiness Check ({new Date(liveReport.checkedAt).toLocaleString()})</h2>
          <div>Page Accessible: <strong>{String(liveReport.pageAccessible)}</strong> · Lead Forms: <strong>{String(liveReport.leadFormsAccessible)}</strong> · Ad Account: <strong>{String(liveReport.adAccountAccessible)}</strong> · Subscribed (`leadgen`): <strong>{String(liveReport.webhookSubscribed)}</strong></div>
          <div>Missing Permissions: <code>{liveReport.missingPermissions.join(', ') || 'none'}</code></div>
          {liveReport.errors.map((err, i) => (
            <div key={i} className="rounded bg-amber-50 border border-amber-200 px-3 py-1.5 text-amber-900">
              <strong>{err.area}</strong> [{err.code}]: {err.message}
            </div>
          ))}
        </div>
      )}

      <div className="card p-5">
        <h2 className="font-semibold mb-3">Recent Webhook Receipts (zero PII displayed)</h2>
        {data.recentReceipts.length === 0 ? (
          <div className="text-sm text-slate-500">No Meta webhook notifications received yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table text-xs">
              <thead>
                <tr>
                  <th>Leadgen ID</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Form / Campaign / Ad</th>
                  <th>Error</th>
                  <th>Received</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.recentReceipts.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono">{r.platformLeadId}</td>
                    <td>{r.status}{r.deadLetteredAt ? ' (DLQ)' : ''}</td>
                    <td>{r.attempts}/{r.maxAttempts}</td>
                    <td className="font-mono text-[11px]">{r.formId || '-'} / {r.campaignId || '-'} / {r.adId || '-'}</td>
                    <td className="max-w-[240px] truncate">{r.lastErrorCode ? `${r.lastErrorCode}: ${r.lastErrorMessage || ''}` : '-'}</td>
                    <td>{new Date(r.receivedAt).toLocaleString()}</td>
                    <td>
                      {(r.status === 'FAILED' || r.status === 'REQUIRES_REVIEW') && (
                        <button type="button" onClick={() => retryReceipt(r.id)} disabled={busy !== null} className="btn-secondary text-[11px] py-1 px-2">
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
