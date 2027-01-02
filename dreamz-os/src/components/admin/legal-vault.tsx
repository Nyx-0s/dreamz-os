'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';

type FileSummary = {
  id: string;
  title: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  source: string;
  folderPath: string | null;
};
type RegisterItem = {
  id: string;
  title: string;
  category: string;
  status: string;
  expiryDate: string | null;
  notes: string | null;
  fileId: string | null;
  file: FileSummary | null;
};
type VaultFile = FileSummary & {
  driveModifiedAt: string | null;
  createdAt: string;
  registerItem: { id: string; title: string } | null;
};
type DriveInfo = {
  drive: { folderId: string; folderUrl: string; folderName: string | null; lastSync: { status: string; message: string | null; at: string } | null };
  files: { total: number; drive: number; uploaded: number };
  register: { total: number; onFile: number; required: number };
};

const CATEGORIES = ['Authority & representation', 'Incorporation', 'Tax & registration', 'Office & premises', 'Labour & statutory', 'Banking', 'Other'];
const STATUS_LABEL: Record<string, string> = {
  REQUIRED: 'Needed',
  ON_FILE: 'On file',
  RENEWAL_DUE: 'Renewal due',
  EXPIRED: 'Expired',
  NOT_APPLICABLE: 'Not applicable',
};
const STATUS_CLASS: Record<string, string> = {
  REQUIRED: 'badge-warn',
  ON_FILE: 'badge-success',
  RENEWAL_DUE: 'badge-warn',
  EXPIRED: 'badge-danger',
  NOT_APPLICABLE: 'badge-muted',
};

function size(n: number | null | undefined) {
  if (!n || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
const day = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString() : '—');

export function LegalVault() {
  const [items, setItems] = useState<RegisterItem[]>([]);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [info, setInfo] = useState<DriveInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [syncText, setSyncText] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ title: '', category: CATEGORIES[0], expiryDate: '', notes: '' });

  const load = useCallback(async () => {
    try {
      const [r1, r2, r3] = await Promise.all([
        fetch('/api/legal/register').then((r) => r.json().catch(() => ({}))),
        fetch('/api/legal/files').then((r) => r.json().catch(() => ({}))),
        fetch('/api/legal/drive').then((r) => r.json().catch(() => ({}))),
      ]);
      if (r1.error) setErr(r1.error);
      setItems(r1.items || []);
      setFiles(r2.files || []);
      setInfo(r3.drive ? r3 : null);
    } catch {
      setErr('Could not load the legal vault.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function call(url: string, init?: RequestInit) {
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function mutate(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await work();
      setMsg(done);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  // ---- register ----
  const patchItem = (id: string, body: Record<string, unknown>, done: string) =>
    mutate(() => call(`/api/legal/register/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), done);

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!addForm.title.trim()) return;
    await mutate(
      () =>
        call('/api/legal/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: addForm.title,
            category: addForm.category,
            expiryDate: addForm.expiryDate || null,
            notes: addForm.notes || null,
          }),
        }),
      'Added to the legal register.',
    );
    setAddForm({ title: '', category: CATEGORIES[0], expiryDate: '', notes: '' });
    setShowAdd(false);
  }

  async function deleteItem(item: RegisterItem) {
    if (!window.confirm(`Remove "${item.title}" from the register? The attached file (if any) stays in the vault.`)) return;
    await mutate(() => call(`/api/legal/register/${item.id}`, { method: 'DELETE' }), 'Removed from the register.');
  }

  // ---- files ----
  async function uploadFor(item: RegisterItem, file: File | null | undefined) {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('registerItemId', item.id);
    await mutate(() => call('/api/legal/files/upload', { method: 'POST', body: fd }), `Uploaded for "${item.title}".`);
  }

  async function downloadFile(id: string) {
    setErr('');
    try {
      const res = await fetch(`/api/legal/files/${id}/download`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Download failed');
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const star = cd.match(/filename\*=UTF-8''([^;]+)/i);
      const plain = cd.match(/filename="([^"]+)"/);
      const name = star ? decodeURIComponent(star[1]) : plain?.[1] || 'document';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setMsg(`Downloaded ${name} (logged).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Download failed');
    }
  }

  async function deleteFile(f: VaultFile) {
    const note = f.source === 'DRIVE' ? ' The original in Google Drive is not touched.' : '';
    if (!window.confirm(`Remove "${f.title}" from the CRM vault?${note}`)) return;
    await mutate(() => call(`/api/legal/files/${f.id}`, { method: 'DELETE' }), 'File removed from the vault.');
  }

  // ---- drive sync ----
  async function syncDrive() {
    if (syncing) return;
    setSyncing(true);
    setErr('');
    setMsg('');
    setSyncErrors([]);
    setSyncText('Reading the Google Drive folder…');
    let copied = 0;
    let updated = 0;
    let failed = 0;
    const errors: string[] = [];
    try {
      for (let round = 0; round < 80; round++) {
        const res = await fetch('/api/legal/drive/sync', { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErr(data.error || 'Sync failed');
          break;
        }
        copied += data.imported || 0;
        updated += data.updated || 0;
        failed += data.failed || 0;
        if (Array.isArray(data.errors)) errors.push(...data.errors);
        const processed = (data.totalFiles || 0) - (data.remaining || 0);
        setSyncText(`Copying into the CRM: ${processed} of ${data.totalFiles} files checked (${copied} new, ${updated} updated)…`);
        if (data.done) {
          setMsg(
            `Drive sync finished: ${copied} new file(s) copied, ${updated} updated${failed ? `, ${failed} could not be copied` : ''}. ` +
              `The vault now mirrors ${data.totalFiles} file(s) from ${data.folders} folder(s).`,
          );
          break;
        }
        if ((data.imported || 0) + (data.updated || 0) === 0 && (data.failed || 0) > 0) {
          setMsg(`Drive sync stopped after ${failed} failed download(s). Nothing more could be copied in this round.`);
          break;
        }
      }
      setSyncErrors(errors.slice(0, 6));
      await load();
    } catch {
      setErr('Could not reach the server during the Drive sync. Check the connection and try again.');
    } finally {
      setSyncText('');
      setSyncing(false);
    }
  }

  const freeFiles = useMemo(() => files.filter((f) => !f.registerItem), [files]);
  const shownFiles = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => `${f.title} ${f.folderPath || ''} ${f.registerItem?.title || ''}`.toLowerCase().includes(q));
  }, [files, filter]);

  if (loading) return <div className="text-sm text-slate-500">Loading the legal vault…</div>;
  if (!info && err) {
    return (
      <div className="card p-5">
        <h1 className="text-2xl font-bold">Legal &amp; Compliance</h1>
        <p className="text-sm text-red-600 mt-2">{err}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Legal &amp; Compliance</h1>
          <p className="text-sm text-slate-500">
            Company legal documents (PoA, registrations, policies) in one register, with the files kept in private CRM storage.
            Only admins can open this page, and every download is logged.
          </p>
        </div>
        <button className="btn-secondary" onClick={() => load()} disabled={busy || syncing}>Refresh</button>
      </div>

      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {msg && <div className="text-sm text-green-700 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}
      {syncErrors.length > 0 && (
        <div className="text-sm text-amber-900 bg-amber-50 border border-amber-100 rounded p-2">
          <div className="font-medium">Not copied:</div>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">
            {syncErrors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="card p-4"><div className="text-sm text-slate-500">On file</div><div className="text-2xl font-bold mt-1">{info?.register.onFile ?? 0}<span className="text-base font-normal text-slate-400"> / {info?.register.total ?? 0}</span></div></div>
        <div className="card p-4"><div className="text-sm text-slate-500">Still needed</div><div className="text-2xl font-bold mt-1">{info?.register.required ?? 0}</div></div>
        <div className="card p-4"><div className="text-sm text-slate-500">From Google Drive</div><div className="text-2xl font-bold mt-1">{info?.files.drive ?? 0}</div></div>
        <div className="card p-4"><div className="text-sm text-slate-500">Uploaded here</div><div className="text-2xl font-bold mt-1">{info?.files.uploaded ?? 0}</div></div>
      </div>

      {/* Google Drive mirror */}
      {info && (
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-semibold">Google Drive folder</h2>
              <p className="text-sm text-slate-500 mt-1 max-w-2xl">
                Files placed in{' '}
                <a className="text-brand-700 hover:underline" href={info.drive.folderUrl} target="_blank" rel="noreferrer">
                  {info.drive.folderName || 'the shared Drive folder'}
                </a>{' '}
                are copied into private CRM storage when you sync, and can then be downloaded from this page. Upload your new
                legal documents in Drive and press Sync.
              </p>
              {info.drive.lastSync && (
                <p className="text-xs text-slate-500 mt-2">
                  Last sync: {new Date(info.drive.lastSync.at).toLocaleString()} — {info.drive.lastSync.message || info.drive.lastSync.status}
                </p>
              )}
            </div>
            <button className="btn-primary" onClick={syncDrive} disabled={syncing || busy}>
              {syncing ? 'Syncing…' : 'Sync from Drive'}
            </button>
          </div>
          {syncing && syncText && <p className="text-sm text-slate-600 mt-3">{syncText}</p>}
          <p className="text-xs text-slate-400 mt-2">
            The Drive folder must stay shared as “Anyone with the link” for the sync to read it. The copies in the CRM are private:
            they are served only to signed-in admins through this app, never through a public link.
          </p>
        </div>
      )}

      {/* Legal register */}
      <div className="card p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <div>
            <h2 className="font-semibold">Legal register <span className="text-slate-400 font-normal">({items.length})</span></h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Starter checklist for a registered business in India — confirm applicability with your CA / advocate. Mark what does not
              apply as “Not applicable”, attach the scanned copy, and add anything missing.
            </p>
          </div>
          <button className="btn-secondary" onClick={() => setShowAdd((v) => !v)}>{showAdd ? 'Close' : 'Add document'}</button>
        </div>

        {showAdd && (
          <form onSubmit={addItem} className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4 border border-slate-200 rounded p-3">
            <div className="md:col-span-2">
              <label className="label" htmlFor="legal-add-title">Document name *</label>
              <input id="legal-add-title" className="input" value={addForm.title} onChange={(e) => setAddForm({ ...addForm, title: e.target.value })} placeholder="e.g. Power of Attorney — bank operations" required />
            </div>
            <div>
              <label className="label" htmlFor="legal-add-cat">Category</label>
              <select id="legal-add-cat" className="input" value={addForm.category} onChange={(e) => setAddForm({ ...addForm, category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="legal-add-expiry">Renewal / expiry (optional)</label>
              <input id="legal-add-expiry" className="input" type="date" value={addForm.expiryDate} onChange={(e) => setAddForm({ ...addForm, expiryDate: e.target.value })} />
            </div>
            <div className="md:col-span-3">
              <label className="label" htmlFor="legal-add-notes">Notes (optional)</label>
              <input id="legal-add-notes" className="input" value={addForm.notes} onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })} placeholder="Who holds the original, registration number, next step…" />
            </div>
            <div className="flex items-end">
              <button className="btn-primary w-full" type="submit" disabled={busy || !addForm.title.trim()}>Add to register</button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Document</th>
                <th>Category</th>
                <th>Status</th>
                <th>Renewal / expiry</th>
                <th>File</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const expiryKey = it.expiryDate ? it.expiryDate.slice(0, 10) : '';
                const expired = !!expiryKey && expiryKey < new Date().toISOString().slice(0, 10) && it.status !== 'NOT_APPLICABLE';
                return (
                  <tr key={it.id}>
                    <td className="align-top min-w-[240px]">
                      <div className="font-medium">{it.title}</div>
                      {it.notes && <div className="text-xs text-slate-500 mt-0.5 max-w-md">{it.notes}</div>}
                    </td>
                    <td className="align-top text-sm text-slate-600 whitespace-nowrap">{it.category}</td>
                    <td className="align-top">
                      <span className={`${STATUS_CLASS[it.status] || 'badge-info'} inline-block mb-1`}>{STATUS_LABEL[it.status] || it.status}</span>
                      <select
                        aria-label={`Status for ${it.title}`}
                        className="input text-xs py-1"
                        value={it.status}
                        disabled={busy}
                        onChange={(e) => patchItem(it.id, { status: e.target.value }, `Status of "${it.title}" set to ${STATUS_LABEL[e.target.value] || e.target.value}.`)}
                      >
                        {Object.keys(STATUS_LABEL).map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td className="align-top">
                      <input
                        aria-label={`Renewal or expiry date for ${it.title}`}
                        type="date"
                        className="input text-xs py-1"
                        value={expiryKey}
                        disabled={busy}
                        onChange={(e) => patchItem(it.id, { expiryDate: e.target.value || null }, e.target.value ? `Renewal date saved for "${it.title}".` : `Renewal date cleared for "${it.title}".`)}
                      />
                      {expired && <div className="text-xs text-red-600 mt-1">Date has passed</div>}
                    </td>
                    <td className="align-top min-w-[200px]">
                      {it.file ? (
                        <div>
                          <div className="text-sm break-all">{it.file.fileName}</div>
                          <div className="text-xs text-slate-500">
                            {size(it.file.sizeBytes)} · {it.file.source === 'DRIVE' ? 'from Google Drive' : 'uploaded here'}
                          </div>
                          <div className="flex gap-3 mt-1">
                            <button className="text-sm text-brand-700 hover:underline" onClick={() => downloadFile(it.file!.id)}>Download</button>
                            <button
                              className="text-sm text-slate-500 hover:underline"
                              disabled={busy}
                              onClick={() => patchItem(it.id, { fileId: null }, `File detached from "${it.title}" (it stays in the vault).`)}
                            >
                              Detach
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">No file attached</span>
                      )}
                    </td>
                    <td className="align-top min-w-[230px]">
                      <div className="flex flex-col gap-2">
                        <label className="btn-secondary text-xs inline-flex items-center justify-center cursor-pointer">
                          {it.file ? 'Upload a new file' : 'Upload file'}
                          <input
                            type="file"
                            className="hidden"
                            accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.doc,.docx,.xls,.xlsx"
                            disabled={busy}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              uploadFor(it, f);
                            }}
                          />
                        </label>
                        {freeFiles.length > 0 && (
                          <select
                            aria-label={`Attach an existing vault file to ${it.title}`}
                            className="input text-xs py-1"
                            value=""
                            disabled={busy}
                            onChange={(e) => {
                              const fid = e.target.value;
                              if (fid) patchItem(it.id, { fileId: fid }, `Attached to "${it.title}".`);
                            }}
                          >
                            <option value="">{it.file ? 'Replace with a vault file…' : 'Attach from vault…'}</option>
                            {freeFiles.map((f) => (
                              <option key={f.id} value={f.id}>
                                {(f.folderPath ? `${f.folderPath} / ` : '') + f.title}
                              </option>
                            ))}
                          </select>
                        )}
                        <button className="text-xs text-red-600 hover:underline text-left" disabled={busy} onClick={() => deleteItem(it)}>
                          Remove entry
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {items.length === 0 && (
                <tr><td colSpan={6} className="py-4 text-slate-500">The register is empty. Use “Add document” to start one.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vault files */}
      <div className="card p-5">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
          <div>
            <h2 className="font-semibold">Files in the vault <span className="text-slate-400 font-normal">({files.length})</span></h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Private copies — admins only, no public links. “Used by” shows which register entry the file is attached to.
            </p>
          </div>
          <input
            className="input max-w-xs"
            placeholder="Search files or folders…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            aria-label="Search vault files"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>File</th>
                <th>Drive folder</th>
                <th>Size</th>
                <th>Used by</th>
                <th>Added</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {shownFiles.map((f) => (
                <tr key={f.id}>
                  <td className="align-top">
                    <div className="font-medium break-all">{f.title}</div>
                    <span className={`${f.source === 'DRIVE' ? 'badge-info' : 'badge-muted'} inline-block mt-1`}>{f.source === 'DRIVE' ? 'From Google Drive' : 'Uploaded here'}</span>
                  </td>
                  <td className="align-top text-sm text-slate-600">{f.folderPath || '—'}</td>
                  <td className="align-top text-sm text-slate-600 whitespace-nowrap">{size(f.sizeBytes)}</td>
                  <td className="align-top text-sm text-slate-600">{f.registerItem ? f.registerItem.title : <span className="text-slate-400">—</span>}</td>
                  <td className="align-top text-sm text-slate-600 whitespace-nowrap">{day(f.createdAt)}</td>
                  <td className="align-top whitespace-nowrap">
                    <button className="text-sm text-brand-700 hover:underline mr-3" onClick={() => downloadFile(f.id)}>Download</button>
                    <button className="text-sm text-red-600 hover:underline" disabled={busy} onClick={() => deleteFile(f)}>Delete</button>
                  </td>
                </tr>
              ))}
              {shownFiles.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-slate-500">
                    {files.length === 0
                      ? 'No files yet. Press “Sync from Drive” above to copy the files from the Google Drive folder, or upload one on a register entry.'
                      : 'No file matches that search.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
