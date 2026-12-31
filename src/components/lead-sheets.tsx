'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';

type UserOpt = { id: string; name: string; email: string; roles: string[]; department?: string | null; designation?: string | null };
type CellColors = { bg?: Record<string, string>; fg?: Record<string, string> };
type LinkFields = {
  sourceType?: string | null; sourceUrl?: string | null;
  lastSyncedAt?: string | null; lastSyncAttemptAt?: string | null; lastSyncError?: string | null;
  colorsSyncedAt?: string | null; colorsError?: string | null; colorsConfigured?: boolean;
};
type SheetItem = {
  id: string; name: string; fileName?: string | null; columns: string[]; rowCount: number; leadsCreated: number;
  createdAt: string; uploadedBy?: { id: string; name: string } | null; grantedUserIds: string[];
} & LinkFields;
type SheetRowItem = {
  id: string; rowIndex: number; data: Record<string, string>; format?: CellColors | null; leadId?: string | null;
  lead: { id: string; status: string; vertical: string; archived: boolean; owner?: { id: string; name: string } | null } | null;
};
type SheetDetail = {
  sheet: {
    id: string; name: string; fileName?: string | null; columns: string[]; rowCount: number; leadsCreated: number; createdAt: string;
    uploadedBy?: { id: string; name: string } | null; access?: { id: string; name: string; email: string }[];
  } & LinkFields;
  rows: SheetRowItem[];
  pagination: { page: number; limit: number; total: number; pages: number };
  canManage: boolean;
  canOpenCrm: boolean;
};

const VERTICAL_CHOICES = ['AUTO', 'IMMIGRATION', 'ACADEMY', 'MBBS', 'EDUCATION', 'INFRA', 'FOUNDATION', 'GENERAL'];
const PAGE_SIZE = 50;
/** Opening the page re-checks a linked Google Sheet at most this often (matches AUTO_SYNC_STALE_MS on the server). */
const AUTO_SYNC_AFTER_MS = 45_000;

function plural(n: number, word: string) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

function timeAgo(iso?: string | null) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (sec < 10) return 'just now';
  if (sec < 60) return `${sec} seconds ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleString();
}

export function LeadSheets() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [sheets, setSheets] = useState<SheetItem[]>([]);
  const [users, setUsers] = useState<UserOpt[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const [savingAccess, setSavingAccess] = useState('');
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState<{ name: string; vertical: string; file: File | null }>({ name: '', vertical: 'AUTO', file: null });
  const [uploadResult, setUploadResult] = useState<{ rows: number; leadsCreated: number; skipped: number; failed: number; columns: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [linkForm, setLinkForm] = useState({ url: '', name: '', vertical: 'AUTO' });
  const [linking, setLinking] = useState(false);
  const [linkResult, setLinkResult] = useState<{ rows: number; leadsCreated: number; skipped: number; failed: number; columns: string[] } | null>(null);
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const autoTried = useRef<Set<string>>(new Set());
  const autoRunning = useRef(false);
  const openRef = useRef<{ id: string | null; page: number; q: string }>({ id: null, page: 1, q: '' });

  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SheetDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailQ, setDetailQ] = useState('');
  const [detailPage, setDetailPage] = useState(1);

  openRef.current = { id: openId, page: detailPage, q: detailQ };

  const loadSheets = useCallback(async (opts: { autoSync?: boolean } = {}) => {
    setLoading(true);
    const res = await fetch('/api/lead-sheets');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Failed to load sheets'); setLoading(false); return; }
    setIsAdmin(!!data.isAdmin);
    const list = (data.sheets || []) as SheetItem[];
    setSheets(list);
    setUsers(data.users || []);
    setDrafts(() => {
      const next: Record<string, string[]> = {};
      for (const s of list) next[s.id] = s.grantedUserIds || [];
      return next;
    });
    setLoading(false);
    void opts;
  }, []);

  useEffect(() => { loadSheets(); }, [loadSheets]);

  const openSheet = useCallback(async (id: string, page = 1, q = '') => {
    setOpenId(id);
    setDetailPage(page);
    setDetailLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (q.trim()) params.set('q', q.trim());
    const res = await fetch(`/api/lead-sheets/${id}?${params.toString()}`);
    const data = await res.json().catch(() => ({}));
    setDetailLoading(false);
    if (!res.ok) { setDetail(null); setError(data.error || 'Failed to open sheet'); return; }
    setError('');
    setDetail(data);
  }, []);

  // Search inside the open sheet (debounced).
  useEffect(() => {
    if (!openId) return;
    const t = setTimeout(() => { openSheet(openId, 1, detailQ); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailQ]);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!form.file) { setError('Choose an Excel (.xlsx) or CSV file first.'); return; }
    setUploading(true); setError(''); setNotice(''); setUploadResult(null);
    const fd = new FormData();
    fd.append('file', form.file);
    fd.append('name', form.name);
    fd.append('vertical', form.vertical);
    const res = await fetch('/api/lead-sheets', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    setUploading(false);
    if (!res.ok) { setError(data.error || 'Upload failed'); return; }
    setUploadResult(data.summary || null);
    setForm({ name: '', vertical: form.vertical, file: null });
    if (fileRef.current) fileRef.current.value = '';
    await loadSheets();
    setDetailQ('');
    await openSheet(data.sheet.id, 1, '');
  }

  async function syncNow(id: string, silent = false) {
    setSyncing((prev) => ({ ...prev, [id]: true }));
    if (!silent) { setError(''); setNotice(''); }
    let res: Response | null = null;
    try { res = await fetch(`/api/lead-sheets/${id}/sync`, { method: 'POST' }); } catch { res = null; }
    const data = res ? await res.json().catch(() => ({})) : {};
    setSyncing((prev) => { const next = { ...prev }; delete next[id]; return next; });
    if (!res || !res.ok) {
      if (!silent) setError(data.error || 'Could not sync with Google Sheets. Try again in a moment.');
      await loadSheets({ autoSync: false });
      const cur = openRef.current;
      if (cur.id === id) await openSheet(id, cur.page, cur.q);
      return false;
    }
    const sum = data.summary || {};
    if (!silent) {
      const colourNote = sum.colors === 'ok'
        ? ` Cell colours refreshed${sum.colorsUpdated ? ` on ${plural(sum.colorsUpdated, 'row')}` : ''}.`
        : sum.colors === 'error'
          ? ' Cell colours could not be read from Google — values are up to date and the last known colours are kept.'
          : ' Cell colours are not configured yet.';
      setNotice(`Google Sheet checked — ${plural(sum.added || 0, 'new lead')} added, ${sum.updated || 0} row${sum.updated === 1 ? '' : 's'} updated, ${sum.unchanged || 0} unchanged.${colourNote}`);
    }
    await loadSheets({ autoSync: false });
    const cur = openRef.current;
    if (cur.id === id) await openSheet(id, cur.page, cur.q);
    return true;
  }

  // Linked Google Sheets: quietly check for new rows each time the page is opened (the server throttles per sheet).
  useEffect(() => {
    if (loading || autoRunning.current || sheets.length === 0) return;
    const now = Date.now();
    const stale = sheets.filter((s) => s.sourceType === 'GOOGLE_SHEET'
      && !autoTried.current.has(s.id)
      && (!s.lastSyncAttemptAt || now - new Date(s.lastSyncAttemptAt).getTime() > AUTO_SYNC_AFTER_MS));
    if (stale.length === 0) return;
    autoRunning.current = true;
    (async () => {
      try {
        for (const s of stale) {
          autoTried.current.add(s.id);
          await syncNow(s.id, true);
        }
      } finally {
        autoRunning.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, sheets]);

  async function linkSheet(e: React.FormEvent) {
    e.preventDefault();
    if (!linkForm.url.trim()) { setError('Paste the Google Sheet link first.'); return; }
    setLinking(true); setError(''); setNotice(''); setLinkResult(null);
    const res = await fetch('/api/lead-sheets/link', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: linkForm.url.trim(), name: linkForm.name, vertical: linkForm.vertical }),
    });
    const data = await res.json().catch(() => ({}));
    setLinking(false);
    if (!res.ok) { setError(data.error || 'Could not link the Google Sheet'); return; }
    autoTried.current.add(data.sheet.id);
    setLinkResult(data.summary || null);
    setLinkForm({ url: '', name: '', vertical: linkForm.vertical });
    await loadSheets({ autoSync: false });
    setDetailQ('');
    await openSheet(data.sheet.id, 1, '');
  }

  function toggleUser(sheetId: string, userId: string, checked: boolean) {
    setDrafts((prev) => {
      const cur = prev[sheetId] || [];
      const next = checked ? Array.from(new Set([...cur, userId])) : cur.filter((id) => id !== userId);
      return { ...prev, [sheetId]: next };
    });
  }

  async function saveAccess(sheetId: string) {
    setSavingAccess(sheetId); setError(''); setNotice('');
    const res = await fetch(`/api/lead-sheets/${sheetId}/access`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds: drafts[sheetId] || [] }),
    });
    const data = await res.json().catch(() => ({}));
    setSavingAccess('');
    if (!res.ok) { setError(data.error || 'Could not save access'); return; }
    const granted: string[] = data.grantedUserIds || [];
    setSheets((prev) => prev.map((s) => (s.id === sheetId ? { ...s, grantedUserIds: granted } : s)));
    setDrafts((prev) => ({ ...prev, [sheetId]: granted }));
    setNotice(granted.length === 0
      ? 'Access saved — only you (Super Admin) can see this sheet now.'
      : `Access saved — ${plural(granted.length, 'person')} can see this sheet besides you.`);
    if (openId === sheetId) openSheet(sheetId, detailPage, detailQ);
  }

  async function removeSheet(id: string, name: string) {
    if (!confirm(`Remove "${name}"? Its leads will be archived in CRM and access is revoked. Nothing is permanently deleted.`)) return;
    setError(''); setNotice('');
    const res = await fetch(`/api/lead-sheets/${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setError(data.error || 'Could not remove the sheet'); return; }
    setNotice(`"${name}" was removed and ${plural(data.archivedLeads || 0, 'lead')} archived.`);
    if (openId === id) { setOpenId(null); setDetail(null); setDetailQ(''); }
    await loadSheets();
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-slate-500 mb-2">Sales / Lead library / Excel import</div>
        <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-[#141414]">Lead Sheets</h1>
        <p className="text-sm text-slate-500 max-w-3xl">
          Upload an Excel (.xlsx) or CSV file, or link a Google Sheet that gets new leads through the day, and every row becomes a CRM lead
          with all its columns kept. Each sheet is private: only the Super Admin and the individual staff members ticked for that sheet can see it — never a whole role.
        </p>
      </div>

      {error && <div className="card p-4 border-l-4 border-red-500 text-sm text-red-700">{error}</div>}
      {notice && <div className="card p-4 border-l-4 border-emerald-500 text-sm text-emerald-800">{notice}</div>}

      {isAdmin && (
        <div className="card p-5">
          <h2 className="font-semibold mb-1">Upload a sheet</h2>
          <p className="text-xs text-slate-500 mb-4">
            Row 1 must be the column headers. Recognised columns: name (or first + last name), phone / mobile, email, interested service or course,
            vertical, city, address, notes — every other column is kept on the sheet and copied into the lead&apos;s notes. Up to 5 MB, 2,000 rows and 80 columns per file.
          </p>
          <form onSubmit={upload} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="label">Sheet name (optional)</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. January walk-in leads" />
            </div>
            <div>
              <label className="label">Default vertical</label>
              <select className="input" value={form.vertical} onChange={(e) => setForm({ ...form, vertical: e.target.value })}>
                {VERTICAL_CHOICES.map((v) => <option key={v} value={v}>{v === 'AUTO' ? 'Auto-detect per row (GENERAL if unclear)' : v}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Excel / CSV file *</label>
              <input
                ref={fileRef} className="input" type="file"
                accept=".xlsx,.xlsm,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })}
              />
            </div>
            <div>
              <button className="btn-primary w-full" disabled={uploading}>{uploading ? 'Importing...' : 'Upload & import leads'}</button>
            </div>
          </form>
          {uploadResult && (
            <div className="mt-4 text-sm bg-[#fbfaf5] border rounded p-3">
              <div className="font-medium">
                Imported {plural(uploadResult.leadsCreated, 'lead')} from {plural(uploadResult.rows, 'row')} across {plural(uploadResult.columns.length, 'column')}.
              </div>
              {uploadResult.skipped > 0 && (
                <div className="text-slate-600">{plural(uploadResult.skipped, 'row')} had no name, phone number or email and {uploadResult.skipped === 1 ? 'was' : 'were'} skipped.</div>
              )}
              {uploadResult.failed > 0 && <div className="text-red-600">{plural(uploadResult.failed, 'row')} could not be saved.</div>}
              <div className="text-xs text-slate-500 mt-1">Only you can see this sheet until you tick people under &ldquo;Who can see this sheet&rdquo;.</div>
            </div>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="card p-5">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <h2 className="font-semibold">Link a Google Sheet</h2>
            <span className="badge badge-success text-[10px]">Live</span>
          </div>
          <p className="text-xs text-slate-500 mb-4">
            For a sheet that gets new rows all day (for example leads pushed in by Zapier). In Google Sheets first choose{' '}
            <strong>Share → General access → &ldquo;Anyone with the link&rdquo; → Viewer</strong>, then copy the sheet link, open the tab you want and paste its link here.
            New rows are added to CRM as leads automatically: every time this page is opened, when you press <strong>Sync now</strong>, and once a day in the background.
            Only rows that were not in the sheet before are added — a sync never edits or removes existing leads, and rows deleted in the Google Sheet stay in CRM.
            Access stays per person, exactly like an uploaded sheet.
          </p>
          <form onSubmit={linkSheet} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="label">Google Sheet link *</label>
              <input className="input" value={linkForm.url} onChange={(e) => setLinkForm({ ...linkForm, url: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/…/edit" />
            </div>
            <div>
              <label className="label">Sheet name (optional)</label>
              <input className="input" value={linkForm.name} onChange={(e) => setLinkForm({ ...linkForm, name: e.target.value })} placeholder="e.g. Meta Get Leads" />
            </div>
            <div>
              <label className="label">Default vertical</label>
              <select className="input" value={linkForm.vertical} onChange={(e) => setLinkForm({ ...linkForm, vertical: e.target.value })}>
                {VERTICAL_CHOICES.map((v) => <option key={v} value={v}>{v === 'AUTO' ? 'Auto-detect per row (GENERAL if unclear)' : v}</option>)}
              </select>
            </div>
            <div className="md:col-span-4">
              <button className="btn-primary" disabled={linking}>{linking ? 'Linking & importing...' : 'Link Google Sheet & import leads'}</button>
            </div>
          </form>
          {linkResult && (
            <div className="mt-4 text-sm bg-[#fbfaf5] border rounded p-3">
              <div className="font-medium">
                Linked — imported {plural(linkResult.leadsCreated, 'lead')} from {plural(linkResult.rows, 'row')} across {plural(linkResult.columns.length, 'column')}.
              </div>
              {linkResult.skipped > 0 && (
                <div className="text-slate-600">{plural(linkResult.skipped, 'row')} had no name, phone number or email and {linkResult.skipped === 1 ? 'was' : 'were'} skipped.</div>
              )}
              {linkResult.failed > 0 && <div className="text-red-600">{plural(linkResult.failed, 'row')} could not be saved.</div>}
              <div className="text-xs text-slate-500 mt-1">Only you can see this sheet until you tick people under &ldquo;Who can see this sheet&rdquo;. New rows in the Google Sheet will be picked up automatically.</div>
            </div>
          )}
        </div>
      )}

      <div className="card p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-semibold">{isAdmin ? `All sheets (${sheets.length})` : 'Sheets shared with you'}</h2>
          <button className="btn-secondary" onClick={() => loadSheets()}>Refresh</button>
        </div>
        {loading ? <div className="text-sm text-slate-500">Loading...</div> : sheets.length === 0 ? (
          <div className="text-sm text-slate-500">
            {isAdmin
              ? 'No lead sheets yet. Upload an Excel or CSV file above, or link a Google Sheet, to get started.'
              : 'No sheets have been shared with you yet. Only the Super Admin can give access to a sheet.'}
          </div>
        ) : (
          <div className="space-y-4">
            {sheets.map((s) => {
              const draft = drafts[s.id] || [];
              const granted = s.grantedUserIds || [];
              return (
                <div key={s.id} className={`border rounded-lg p-4 ${openId === s.id ? 'border-[#b99b3d] bg-[#fdfcf7]' : 'border-[#eceee6]'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{s.name}</span>
                        {s.sourceType === 'GOOGLE_SHEET' && <span className="badge badge-success text-[10px]">Linked Google Sheet</span>}
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        {plural(s.leadsCreated, 'lead')} · {plural(s.rowCount, 'row')} · {plural(s.columns.length, 'column')}
                        {s.sourceType === 'GOOGLE_SHEET'
                          ? ` · ${s.lastSyncedAt ? `last checked ${timeAgo(s.lastSyncedAt)}` : 'not synced yet'}`
                          : `${s.fileName ? ` · ${s.fileName}` : ''} · uploaded ${new Date(s.createdAt).toLocaleDateString()}`}
                        {s.uploadedBy ? ` by ${s.uploadedBy.name}` : ''}
                      </div>
                      {s.sourceType === 'GOOGLE_SHEET' && s.lastSyncError && (
                        <div className="text-xs text-red-600 mt-1">Last check failed: {s.lastSyncError}</div>
                      )}
                      {s.sourceType === 'GOOGLE_SHEET' && s.sourceUrl && (
                        <a className="text-xs text-brand-700 hover:underline" href={s.sourceUrl} target="_blank" rel="noreferrer">Open Google Sheet &#8599;</a>
                      )}
                      {isAdmin && (
                        <div className="text-xs mt-2">
                          {granted.length === 0 ? (
                            <span className="text-slate-500">Visible to you only.</span>
                          ) : (
                            <span className="text-slate-700">
                              Visible to you + {plural(granted.length, 'person')}: {granted.map((id) => users.find((u) => u.id === id)?.name || 'Unknown').join(', ')}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {s.sourceType === 'GOOGLE_SHEET' && (
                        <button className="btn-secondary" disabled={!!syncing[s.id]} onClick={() => syncNow(s.id)}>
                          {syncing[s.id] ? 'Checking Google Sheet...' : 'Sync now'}
                        </button>
                      )}
                      <button className="btn-secondary" onClick={() => { setDetailQ(''); openSheet(s.id, 1, ''); }}>
                        {openId === s.id ? 'Reload sheet' : 'Open sheet'}
                      </button>
                      {isAdmin && (
                        <button className="text-xs text-red-600 hover:underline px-2" onClick={() => removeSheet(s.id, s.name)}>Remove</button>
                      )}
                    </div>
                  </div>

                  {isAdmin && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-medium text-[#7a6420]">Who can see this sheet ({draft.length} selected)</summary>
                      <p className="text-xs text-slate-500 mt-2 mb-3">
                        Tick individual people. Access is per person — it does not depend on anyone&apos;s role, and ticking nobody means only you can see it.
                      </p>
                      {users.length === 0 ? (
                        <div className="text-sm text-slate-500">No other active users. Create staff accounts in Settings → People &amp; access first.</div>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1 max-h-72 overflow-y-auto border rounded p-3 bg-white">
                            {users.map((u) => (
                              <label key={u.id} className="flex items-start gap-2 text-sm py-1 cursor-pointer">
                                <input type="checkbox" className="mt-1" checked={draft.includes(u.id)} onChange={(e) => toggleUser(s.id, u.id, e.target.checked)} />
                                <span>
                                  <span className="font-medium">{u.name}</span>
                                  <span className="block text-xs text-slate-500 break-all">
                                    {u.roles.join(' / ') || 'No role'}{u.department ? ` · ${u.department}` : ''} · {u.email}
                                  </span>
                                </span>
                              </label>
                            ))}
                          </div>
                          <div className="flex items-center gap-3 mt-3">
                            <button className="btn-primary" disabled={savingAccess === s.id} onClick={() => saveAccess(s.id)}>
                              {savingAccess === s.id ? 'Saving...' : 'Save access'}
                            </button>
                            <button className="btn-secondary" onClick={() => setDrafts((prev) => ({ ...prev, [s.id]: s.grantedUserIds || [] }))}>Reset</button>
                          </div>
                        </>
                      )}
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {openId && (
        <div className="card p-5">
          {detailLoading && !detail ? (
            <div className="text-sm text-slate-500">Loading sheet...</div>
          ) : detail && detail.sheet.id === openId ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-semibold text-lg">{detail.sheet.name}</h2>
                  <div className="text-xs text-slate-500">
                    {plural(detail.pagination.total, 'row')} shown · {plural(detail.sheet.columns.length, 'column')} · {plural(detail.sheet.leadsCreated, 'CRM lead')}
                    {detail.sheet.sourceType === 'GOOGLE_SHEET'
                      ? ` · linked Google Sheet · ${detail.sheet.lastSyncedAt ? `last checked ${timeAgo(detail.sheet.lastSyncedAt)}` : 'not synced yet'}`
                      : (detail.sheet.fileName ? ` · ${detail.sheet.fileName}` : '')}
                  </div>
                  {detail.sheet.sourceType === 'GOOGLE_SHEET' && detail.sheet.lastSyncError && (
                    <div className="text-xs text-red-600 mt-1">Last check failed: {detail.sheet.lastSyncError}</div>
                  )}
                  {detail.sheet.sourceType === 'GOOGLE_SHEET' && (
                    detail.sheet.colorsError ? (
                      <div className="text-xs text-amber-700 mt-1">Cell colours: {detail.sheet.colorsError}</div>
                    ) : detail.sheet.colorsSyncedAt ? (
                      <div className="text-xs text-slate-500 mt-1">Cell colours from the Google Sheet updated {timeAgo(detail.sheet.colorsSyncedAt)} — the colours people set in the sheet show on each cell below.</div>
                    ) : detail.sheet.colorsConfigured ? (
                      <div className="text-xs text-slate-500 mt-1">Cell colours will be copied from the Google Sheet on the next sync.</div>
                    ) : (
                      <div className="text-xs text-slate-500 mt-1">Cell colours are not configured yet — values sync normally; colours from the Google Sheet will show here once a Google Sheets API key is added on the server.</div>
                    )
                  )}
                  {detail.sheet.access && detail.sheet.access.length > 0 && (
                    <div className="text-xs text-slate-500 mt-1">Access: {detail.sheet.access.map((a) => a.name).join(', ')}</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 items-center">
                  <input className="input w-56" placeholder="Search this sheet..." value={detailQ} onChange={(e) => setDetailQ(e.target.value)} />
                  {detail.sheet.sourceType === 'GOOGLE_SHEET' ? (
                    <button className="btn-secondary" disabled={!!syncing[openId]} onClick={() => syncNow(openId)}>
                      {syncing[openId] ? 'Checking Google Sheet...' : 'Sync & reload'}
                    </button>
                  ) : (
                    <button className="btn-secondary" onClick={() => openSheet(openId, detailPage, detailQ)}>Refresh</button>
                  )}
                  <button className="btn-secondary" onClick={() => { setOpenId(null); setDetail(null); setDetailQ(''); }}>Close</button>
                </div>
              </div>
              <div className="overflow-x-auto border rounded">
                <table className="table">
                  <thead>
                    <tr>
                      <th>#</th>
                      {detail.sheet.columns.map((c) => <th key={c} className="whitespace-nowrap">{c}</th>)}
                      <th>CRM lead</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="text-xs text-slate-400 align-top">{r.rowIndex + 2}</td>
                        {detail.sheet.columns.map((c) => {
                          const v = String(r.data?.[c] ?? '');
                          const hex = (x?: string) => (x && /^#[0-9a-fA-F]{6}$/.test(x) ? x : undefined);
                          const bg = hex(r.format?.bg?.[c]);
                          const fg = hex(r.format?.fg?.[c]);
                          return (
                            <td
                              key={c}
                              style={{ ...(bg ? { backgroundColor: bg } : {}), ...(fg ? { color: fg } : {}) }}
                              className="align-top text-sm max-w-[280px] break-words whitespace-pre-wrap"
                            >
                              {v || <span style={bg ? { color: '#94a3b8' } : undefined} className={bg ? '' : 'text-slate-300'}>—</span>}
                            </td>
                          );
                        })}
                        <td className="align-top whitespace-nowrap">
                          {r.lead ? (
                            <div className="space-y-1">
                              <span className={`badge text-[10px] ${r.lead.archived ? 'badge' : 'badge badge-success'}`}>{r.lead.archived ? 'Archived' : r.lead.status}</span>
                              <div className="text-[10px] text-slate-400">{r.lead.vertical}</div>
                              {detail.canOpenCrm && !r.lead.archived && (
                                <Link className="block text-xs text-brand-700 hover:underline" href={`/leads/${r.lead.id}`}>Open in CRM</Link>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Not linked</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {detail.rows.length === 0 && (
                      <tr><td colSpan={detail.sheet.columns.length + 2} className="py-6 text-slate-500">{detailQ ? 'No rows match your search.' : 'This sheet has no rows.'}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between mt-4 text-sm">
                <div className="text-slate-500">Page {detail.pagination.page} of {detail.pagination.pages} ({plural(detail.pagination.total, 'row')})</div>
                <div className="flex gap-2">
                  <button className="btn-secondary" disabled={detail.pagination.page <= 1 || detailLoading} onClick={() => openSheet(openId, detail.pagination.page - 1, detailQ)}>Prev</button>
                  <button className="btn-secondary" disabled={detail.pagination.page >= detail.pagination.pages || detailLoading} onClick={() => openSheet(openId, detail.pagination.page + 1, detailQ)}>Next</button>
                </div>
              </div>
            </>
          ) : detailLoading ? (
            <div className="text-sm text-slate-500">Loading sheet...</div>
          ) : (
            <div className="text-sm text-slate-500">This sheet could not be opened. It may have been removed or your access was revoked.</div>
          )}
        </div>
      )}

      {!isAdmin && !loading && sheets.length > 0 && (
        <p className="text-xs text-slate-500">
          Access to a sheet is given by the Super Admin to individual people. If you need another sheet, ask the Super Admin to tick your name on it.
        </p>
      )}
    </div>
  );
}
