'use client';
import { useCallback, useEffect, useState } from 'react';

type AdminUser = {
  id: string; name: string; email: string; status: 'ACTIVE' | 'INACTIVE'; mustChangePassword: boolean;
  roles: string[]; directPermissions?: string[]; department: string | null; designation: string | null; employeeId: string | null;
  managerId?: string | null; managerName?: string | null;
};
type RoleRow = { id: string; name: string; description: string | null; users: number; permissions: string[]; pending?: boolean };
type PermissionRow = { key: string; description: string | null };
type EmployeeOption = { id: string; name: string; department: string | null; designation: string | null; userId: string | null };
type BulkResult = {
  created: { name: string; email: string; roles: string[]; temporaryPassword: string }[];
  skipped: { name: string; email: string; reason: string }[];
  failed: { name: string; error: string }[];
  warnings: string[];
  errors?: { line: string; error: string }[];
};

const PERMISSION_LABELS: Record<string, string> = {
  '*': 'All permissions (Super Admin level)',
  'crm.*': 'CRM — leads, follow-ups, tasks',
  'pipelines.*': 'Pipelines & case stages',
  'documents.*': 'Documents',
  'immigration.*': 'Immigration cases',
  'academy.*': 'Language Academy',
  'mbbs.*': 'MBBS Abroad',
  'education.*': 'Education vertical',
  'infra.*': 'Infra Solutions',
  'foundation.*': 'Foundation',
  'hrms.*': 'HRMS — employees, attendance, leave, payroll',
  'finance.*': 'Finance — charges, payments, refunds',
  'reports.*': 'Reports & exports',
  'settings.*': 'Settings & automation configuration',
  'admin.*': 'User & access administration',
  'calls.*': 'Call logs (all)',
  'calls.read': 'Call logs — view',
  'calls.manage': 'Call logs — manage',
  'inventory.*': 'Inventory — items, stock in/out, low-stock list',
};

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn-secondary text-xs" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard unavailable */ }
    }}>{copied ? 'Copied' : 'Copy'}</button>
  );
}

function TemporaryPasswordPanel({ email, password, onDismiss }: { email: string; password: string; onDismiss: () => void }) {
  return (
    <div className="rounded-xl border-2 border-[#b45309] bg-[#fff8e6] p-4 space-y-2" role="status">
      <div className="text-sm font-semibold text-[#7a3d00]">Temporary password for {email}</div>
      <div className="flex items-center gap-2 flex-wrap">
        <code className="rounded bg-white border border-[#e6d3a3] px-3 py-1.5 text-sm font-mono break-all">{password}</code>
        <CopyButton value={password} />
        <button type="button" className="btn-secondary text-xs" onClick={onDismiss}>Dismiss</button>
      </div>
      <p className="text-xs text-[#7a3d00]">Shown once and never stored in readable form. Share it privately — the person must set their own password at first sign-in.</p>
    </div>
  );
}

// Keys only a Super Admin (the owner) may hand out or take away; locked for everyone else, mirrored by the API.
const SUPER_ADMIN_ONLY_KEYS = ['*', 'admin.*'];
const SUPER_ADMIN_ROLE = 'Super Admin';

export function UserAdmin({ currentUserId, superAdmin = false }: { currentUserId: string; superAdmin?: boolean }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [permissionCatalog, setPermissionCatalog] = useState<PermissionRow[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [emailDomain, setEmailDomain] = useState('dreamz.local');
  const [showBulk, setShowBulk] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<BulkResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [form, setForm] = useState({ name: '', email: '', roles: [] as string[], department: '', designation: '' });
  const [showAdd, setShowAdd] = useState(false);
  const [purgeStep, setPurgeStep] = useState<0 | 1 | 2>(0);
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [purgeMsg, setPurgeMsg] = useState('');

  async function runPurge() {
    setPurgeBusy(true); setErr(''); setMsg(''); setPurgeMsg('');
    try {
      const res = await fetch('/api/admin/purge-non-executives', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'REMOVE' }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Clean-up failed'); setPurgeStep(0); return; }
      const s = d.summary;
      setPurgeMsg(`Archived ${s.usersArchived} account(s) and ${s.employeesArchived} employee record(s). Kept ${s.kept.length}: ${s.kept.map((k: any) => k.email).join(', ')}.`);
      setPurgeStep(0);
      await load();
    } finally { setPurgeBusy(false); }
  }

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [u, r] = await Promise.all([fetch('/api/admin/users'), fetch('/api/admin/roles')]);
      if (!u.ok || !r.ok) { setLoadError('Could not load admin data (permission denied or server error).'); setLoading(false); return; }
      const uj = await u.json(); const rj = await r.json();
      setUsers(uj.users || []); setRoles(rj.roles || []); setDepartments(rj.departments || uj.departments || []);
      setPermissionCatalog(uj.permissionCatalog || []);
      setEmployees(uj.employees || []);
      if (uj.emailDomain) setEmailDomain(uj.emailDomain);
    } catch { setLoadError('Could not load admin data.'); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  function toggle(list: string[], value: string) {
    return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
  }

  async function createUser(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg(''); setIssued(null);
    if (form.roles.length === 0) { setErr('Choose at least one role.'); return; }
    setBusy(true);
    const res = await fetch('/api/admin/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, email: form.email.trim() || undefined, roles: form.roles, department: form.department || undefined, designation: form.designation || undefined }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || 'Could not create user.'); return; }
    setIssued({ email: d.user.email, password: d.temporaryPassword });
    setMsg(`User ${d.user.email} created.`);
    setForm({ name: '', email: '', roles: [], department: form.department, designation: '' });
    setShowAdd(false);
    await load();
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault(); if (!editing) return;
    setErr(''); setMsg(''); setIssued(null);
    if (editing.roles.length === 0) { setErr('A user needs at least one role.'); return; }
    setBusy(true);
    const res = await fetch(`/api/admin/users/${editing.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: editing.name, status: editing.status, roles: editing.roles, permissions: editing.directPermissions || [], department: editing.department || null, designation: editing.designation || null, managerId: editing.managerId || null }) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || 'Could not update user.'); return; }
    setMsg(`Updated ${editing.email}.`);
    setEditing(null);
    await load();
  }

  async function createBulk(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg(''); setIssued(null); setBulkResult(null);
    if (!bulkText.trim()) { setErr('Paste at least one staff line.'); return; }
    setBulkBusy(true);
    const res = await fetch('/api/admin/users/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: bulkText }) });
    const d = await res.json().catch(() => ({}));
    setBulkBusy(false);
    if (!res.ok) {
      if (Array.isArray(d.details?.errors) && d.details.errors.length) setBulkResult({ created: [], skipped: [], failed: [], warnings: [], errors: d.details.errors });
      setErr(d.error || 'Could not create the staff list.');
      return;
    }
    setBulkResult({ created: d.created || [], skipped: d.skipped || [], failed: d.failed || [], warnings: d.warnings || [] });
    setMsg(`Created ${(d.created || []).length} account(s)${(d.skipped || []).length ? `, ${(d.skipped || []).length} already existed` : ''}${(d.failed || []).length ? `, ${(d.failed || []).length} failed` : ''}.`);
    setBulkText('');
    await load();
  }

  async function resetPassword(u: AdminUser) {
    if (!confirm(`Issue a new temporary password for ${u.email}? Their current password stops working immediately.`)) return;
    setErr(''); setMsg(''); setIssued(null);
    const res = await fetch(`/api/admin/users/${u.id}/reset-password`, { method: 'POST' });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Could not reset password.'); return; }
    setIssued({ email: u.email, password: d.temporaryPassword });
    setMsg(`New temporary password issued for ${u.email}.`);
    await load();
  }

  function startEdit(u: AdminUser) {
    setEditing({ ...u, directPermissions: [...(u.directPermissions || [])] });
    setShowAdd(false); setErr(''); setMsg('');
    setTimeout(() => { try { document.getElementById('access-editor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* older browsers */ } }, 60);
  }

  // What the chosen roles already give this person — shown as locked "via role" pills while editing.
  const inheritedFor = (roleNames: string[]) => {
    const keys = new Set<string>();
    for (const name of roleNames) for (const p of roles.find((r) => r.name === name)?.permissions || []) keys.add(p);
    return keys;
  };

  const permissionKeyList = Array.from(new Set([...permissionCatalog.map((p) => p.key), ...roles.flatMap((r) => r.permissions)]))
    .sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b)));

  const roleChecklist = (selected: string[], onToggle: (name: string) => void) => (
    <div className="flex flex-wrap gap-2">
      {(roles.length ? roles.map((r) => r.name) : []).map((name) => {
        if (name === SUPER_ADMIN_ROLE && !superAdmin) {
          return (
            <span key={name} title="Only a Super Admin can assign or remove this role" className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs select-none opacity-60 cursor-not-allowed ${selected.includes(name) ? 'border-[#141414] bg-[#141414] text-white' : 'border-[#d7dbcf] bg-[#f1f2ee] text-[#5a5f55]'}`}>
              {selected.includes(name) ? '✓' : ''} {name} <span className="font-sans">· Super Admin only</span>
            </span>
          );
        }
        return (
          <label key={name} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs cursor-pointer select-none ${selected.includes(name) ? 'border-[#141414] bg-[#141414] text-white' : 'border-[#d7dbcf] bg-white text-[#2a2a26]'}`}>
            <input type="checkbox" className="sr-only" checked={selected.includes(name)} onChange={() => onToggle(name)} />
            {selected.includes(name) ? '✓' : '+'} {name}
          </label>
        );
      })}
    </div>
  );

  const editingInherited = editing ? inheritedFor(editing.roles) : new Set<string>();

  return (
    <div className="space-y-6">
      {issued && <TemporaryPasswordPanel email={issued.email} password={issued.password} onDismiss={() => setIssued(null)} />}
      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" role="alert">{err}</div>}
      {msg && <div className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-3">{msg}</div>}

      <div className="card p-5 border-2 border-[#141414]/15 bg-[#fbfaf4]">
        <h2 className="font-semibold text-lg">Employee access explorer</h2>
        <p className="text-sm text-slate-500">Select an employee to see all of their roles and permissions in one place and tick what they should have. Access is checked on every request, so changes apply the next time they load a page.</p>
        <div className="mt-3 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
          <select className="input flex-1" value={editing?.id || ''} onChange={(e) => { const u = users.find((x) => x.id === e.target.value); if (u) startEdit(u); }} aria-label="Select an employee to view roles and permissions">
            <option value="">Select an employee…</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name} — {u.roles.join(', ') || 'no role'}{u.department ? ` · ${u.department}` : ''}</option>)}
          </select>
          {editing && <button type="button" className="btn-secondary text-sm" onClick={() => setEditing(null)}>Close access editor</button>}
        </div>
        {loading && <div className="text-xs text-slate-500 mt-2">Loading people…</div>}
        {editing && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="font-semibold text-[#141414] text-sm">{editing.name}</span>
            <span>{editing.email}</span>
            <span>Roles: {editing.roles.join(', ') || '—'}</span>
            <span>· {editingInherited.size} via role, {(editing.directPermissions || []).length} extra</span>
            <span className="w-full text-[11px] text-slate-500">Ticking a role or permission below updates the employee’s access editor; press <span className="font-medium">Save changes</span> there to apply.</span>
          </div>
        )}
      </div>

      <div className="card p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
          <div>
            <h2 className="font-semibold text-lg">People &amp; access</h2>
            <p className="text-sm text-slate-500">Create accounts with a generated temporary password, then assign the approved roles, department and any extra permissions for that person. Emails are the person’s first name (<span className="font-mono">firstname@{emailDomain}</span>) unless you type one. Passwords are stored only as bcrypt hashes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary text-sm" onClick={() => { setShowBulk((s) => !s); setShowAdd(false); setBulkResult(null); setErr(''); setMsg(''); }}>{showBulk ? 'Close list' : 'Add staff from a list'}</button>
            <button type="button" className="btn-primary text-sm" onClick={() => { setShowAdd((s) => !s); setShowBulk(false); }}>{showAdd ? 'Close' : 'Add user'}</button>
          </div>
        </div>

        {superAdmin && (
          <div className="rounded-xl border border-[#f0d9d9] bg-[#fdf8f7] p-3 mb-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="text-sm text-slate-600">
                <span className="font-medium text-[#1d1d1a]">Clean start:</span> archive every staff account except Super Admin, MD and CEO. Accounts are deactivated (not deleted) so history stays, and you can add people back one by one with the exact roles and permissions they need.
              </div>
              {purgeStep === 0 && <button type="button" className="btn-secondary text-sm" onClick={() => { setPurgeMsg(''); setPurgeStep(1); }}>Remove non-executive staff</button>}
            </div>
            {purgeStep === 1 && (
              <div className="mt-3 flex items-center gap-2 flex-wrap text-sm">
                <span className="text-red-700">Remove everyone except Super Admin, MD and CEO? They will no longer be able to sign in.</span>
                <button type="button" className="btn-primary text-sm" disabled={purgeBusy} onClick={runPurge}>{purgeBusy ? 'Working…' : 'Yes, archive them'}</button>
                <button type="button" className="btn-secondary text-sm" disabled={purgeBusy} onClick={() => setPurgeStep(0)}>Cancel</button>
              </div>
            )}
            {purgeMsg && <div className="mt-2 text-sm text-green-800">{purgeMsg}</div>}
          </div>
        )}

        {showBulk && (
          <form onSubmit={createBulk} className="rounded-xl border border-[#e3e5dc] bg-[#fbfcf8] p-4 space-y-3 mb-4">
            <div>
              <div className="font-medium text-sm">Add staff from a list</div>
              <p className="text-xs text-slate-500 mt-1">One person per line. Fields are separated by <span className="font-mono">|</span> (you can also paste rows straight from Excel/Sheets with tabs):</p>
              <pre className="mt-2 rounded-lg bg-white border border-[#e3e5dc] p-3 text-[11px] leading-relaxed overflow-x-auto font-mono whitespace-pre">{`Full name | Designation | Department | Roles (comma separated) | Extra permissions (comma separated) | Reports to
Manju | Receptionist | HR & Administration | Reception | - |
Pooja Khurana | Receptionist - Front Desk & Inventory | HR & Administration | Reception | inventory.* |
Tamanna | Study Visa Telecaller | Immigration | Employee | calls.read | Priya Loura`}</pre>
              <p className="text-xs text-slate-500 mt-2">Only the name is required. Roles, permissions and departments are checked exactly (see the role list below). Emails become <span className="font-mono">firstname@{emailDomain}</span>; an account that already exists is skipped, never duplicated. “Reports to” takes another name from the list or any active employee. Temporary passwords are shown once after creating — copy them before closing.</p>
            </div>
            <textarea className="input font-mono text-xs h-44" value={bulkText} onChange={(e) => setBulkText(e.target.value)} placeholder="Manju | Receptionist | HR & Administration | Reception | - |" aria-label="Staff list" spellCheck={false} />
            <button className="btn-primary text-sm" disabled={bulkBusy}>{bulkBusy ? 'Creating accounts…' : 'Create accounts & generate temporary passwords'}</button>
          </form>
        )}

        {bulkResult && (bulkResult.created.length > 0 || bulkResult.skipped.length > 0 || bulkResult.failed.length > 0 || (bulkResult.errors?.length || 0) > 0 || bulkResult.warnings.length > 0) && (
          <div className="rounded-xl border-2 border-[#b45309] bg-[#fff8e6] p-4 space-y-3 mb-4" role="status">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-[#7a3d00]">Staff list result</div>
              <button type="button" className="btn-secondary text-xs" onClick={() => setBulkResult(null)}>Dismiss</button>
            </div>
            {bulkResult.created.length > 0 && (
              <div className="overflow-x-auto rounded border border-[#e6d3a3] bg-white">
                <table className="table">
                  <thead><tr><th>Name</th><th>Login email</th><th>Roles</th><th>Temporary password (shown once)</th></tr></thead>
                  <tbody>
                    {bulkResult.created.map((c) => (
                      <tr key={c.email}>
                        <td className="text-sm">{c.name}</td>
                        <td className="text-sm font-mono">{c.email}</td>
                        <td className="text-xs">{c.roles.join(', ')}</td>
                        <td><div className="flex items-center gap-2"><code className="rounded bg-[#fff8e6] border border-[#e6d3a3] px-2 py-1 text-xs font-mono break-all">{c.temporaryPassword}</code><CopyButton value={c.temporaryPassword} /></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {bulkResult.errors && bulkResult.errors.length > 0 && (
              <ul className="text-xs text-red-700 list-disc pl-5 space-y-0.5">{bulkResult.errors.map((e, i) => <li key={i}>Line {e.line}: {e.error}</li>)}</ul>
            )}
            {bulkResult.skipped.length > 0 && <div className="text-xs text-slate-600">Already existed: {bulkResult.skipped.map((x) => `${x.name} (${x.email})`).join(', ')}</div>}
            {bulkResult.failed.length > 0 && <ul className="text-xs text-red-700 list-disc pl-5 space-y-0.5">{bulkResult.failed.map((f, i) => <li key={i}>{f.name}: {f.error}</li>)}</ul>}
            {bulkResult.warnings.length > 0 && <ul className="text-xs text-amber-800 list-disc pl-5 space-y-0.5">{bulkResult.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            <p className="text-[11px] text-[#7a3d00]">Copy every temporary password now — they are not stored in readable form. Each person sets their own password at first sign-in.</p>
          </div>
        )}

        {showAdd && (
          <form onSubmit={createUser} className="rounded-xl border border-[#e3e5dc] bg-[#fbfcf8] p-4 space-y-3 mb-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input className="input" placeholder="Full name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              <input className="input" type="email" placeholder={`Email (leave blank → firstname@${emailDomain})`} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="off" />
              <select className="input" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
                <option value="">Department (optional)</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <input className="input" placeholder="Designation (optional)" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600 mb-2">Roles</div>
              {roleChecklist(form.roles, (name) => setForm((f) => ({ ...f, roles: toggle(f.roles, name) })))}
            </div>
            <button className="btn-primary text-sm" disabled={busy}>{busy ? 'Creating…' : 'Create user & generate temporary password'}</button>
          </form>
        )}

        {loading && <div className="text-sm text-slate-500 py-6">Loading directory…</div>}
        {loadError && <div className="text-sm text-red-700 py-4">{loadError}</div>}
        {!loading && !loadError && (
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Extra permissions</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">{u.name}{u.id === currentUserId && <span className="badge badge-muted ml-1">you</span>}</td>
                    <td className="break-all">{u.email}</td>
                    <td><div className="flex flex-wrap gap-1">{u.roles.map((r) => <span key={r} className="badge badge-info">{r}</span>)}</div></td>
                    <td>
                      {(u.directPermissions || []).length > 0
                        ? <div className="flex flex-wrap gap-1">{(u.directPermissions || []).map((k) => <span key={k} className="badge badge-warn font-mono" title={`Granted directly to ${u.name}`}>{k}</span>)}</div>
                        : <span className="text-xs text-slate-400">Role only</span>}
                    </td>
                    <td>{u.department || '—'}<div className="text-xs text-slate-500">{u.designation || ''}</div></td>
                    <td>
                      <span className={`badge ${u.status === 'ACTIVE' ? 'badge-success' : 'badge-danger'}`}>{u.status}</span>
                      {u.mustChangePassword && <span className="badge badge-warn ml-1">temp password</span>}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn-secondary text-xs" onClick={() => startEdit(u)}>Edit access</button>
                        {u.id !== currentUserId && <button type="button" className="btn-secondary text-xs" onClick={() => resetPassword(u)}>Reset password</button>}
                      </div>
                    </td>
                  </tr>
                ))}
                {users.length === 0 && <tr><td colSpan={7} className="py-6 text-slate-500">No users yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}

        {editing && (
          <form id="access-editor" onSubmit={saveEdit} className="scroll-mt-24 rounded-xl border-2 border-[#141414] bg-white p-4 space-y-3 mt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold">Access for {editing.name} <span className="font-normal text-slate-500 text-sm">({editing.email})</span></div>
              <button type="button" className="btn-secondary text-xs" onClick={() => setEditing(null)}>Cancel</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required aria-label="Full name" />
              <select className="input" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as 'ACTIVE' | 'INACTIVE' })} aria-label="Status">
                <option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option>
              </select>
              <select className="input" value={editing.department || ''} onChange={(e) => setEditing({ ...editing, department: e.target.value || null })} aria-label="Department">
                <option value="">No department</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <input className="input" placeholder="Designation" value={editing.designation || ''} onChange={(e) => setEditing({ ...editing, designation: e.target.value })} aria-label="Designation" />
              <select className="input" value={editing.managerId || ''} onChange={(e) => setEditing({ ...editing, managerId: e.target.value || null })} aria-label="Reports to">
                <option value="">Reports to: nobody</option>
                {employees.filter((emp) => emp.id !== editing.employeeId).map((emp) => (
                  <option key={emp.id} value={emp.id}>{emp.name}{emp.designation ? ` — ${emp.designation}` : ''}{emp.department ? ` (${emp.department})` : ''}</option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-slate-500 -mt-1">
              <span className="font-medium">Reports to</span> sets the person’s manager. A Team Leader sees their own leads, the people who report to them, and (if a department is set) everyone in that department — so leave the department empty for a leader who should only see their own team.
            </p>
            <div>
              <div className="text-xs font-medium text-slate-600 mb-2">Roles</div>
              {roleChecklist(editing.roles, (name) => setEditing({ ...editing, roles: toggle(editing.roles, name) }))}
            </div>
            <div>
              <div className="text-xs font-medium text-slate-600 mb-1">Extra permissions for this person</div>
              <p className="text-[11px] text-slate-500 mb-2">
                Tap a permission to grant it to <span className="font-medium">{editing.name}</span> directly, on top of what their role gives. Green pills come from the selected role and are kept automatically; revoke a direct grant by tapping it again. Effective access updates at the person’s next page load.
              </p>
              <div className="flex flex-wrap gap-2">
                {permissionKeyList.map((key) => {
                  const viaRole = editingInherited.has(key);
                  const direct = (editing.directPermissions || []).includes(key);
                  if (viaRole) {
                    return <span key={key} title={PERMISSION_LABELS[key] || key} className="inline-flex items-center gap-1 rounded-full border border-[#cfe0c3] bg-[#eef7e8] px-3 py-1.5 text-xs text-[#33502a] font-mono">✓ {key}<span className="font-sans opacity-70">via role</span></span>;
                  }
                  if (!superAdmin && SUPER_ADMIN_ONLY_KEYS.includes(key)) {
                    return <span key={key} title="Only a Super Admin can grant or revoke this permission" className="inline-flex items-center gap-1 rounded-full border border-[#d7dbcf] bg-[#f1f2ee] px-3 py-1.5 text-xs font-mono text-[#5a5f55] opacity-60 cursor-not-allowed select-none">{direct ? '✓' : ''} {key}<span className="font-sans">· Super Admin only</span></span>;
                  }
                  return (
                    <label key={key} title={PERMISSION_LABELS[key] || key} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-mono cursor-pointer select-none ${direct ? 'border-[#b45309] bg-[#fff3d6] text-[#7a3d00]' : 'border-[#d7dbcf] bg-white text-[#2a2a26]'}`}>
                      <input type="checkbox" className="sr-only" checked={direct} onChange={() => setEditing({ ...editing, directPermissions: toggle(editing.directPermissions || [], key) })} />
                      {direct ? '✓' : '+'} {key}
                    </label>
                  );
                })}
                {permissionKeyList.length === 0 && <span className="text-xs text-slate-500">Permission list not loaded. Run <span className="font-mono">npm run roles:sync</span> and reload.</span>}
              </div>
              {(editing.directPermissions || []).length > 0 && (
                <ul className="mt-2 text-[11px] text-slate-600 space-y-0.5">
                  {(editing.directPermissions || []).map((k) => <li key={k}><span className="font-mono">{k}</span> — {PERMISSION_LABELS[k] || 'custom permission'}</li>)}
                </ul>
              )}
            </div>
            <button className="btn-primary text-sm" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
          </form>
        )}
      </div>

      <div className="card p-5">
        <h2 className="font-semibold text-lg">Roles &amp; permissions</h2>
        <p className="text-sm text-slate-500 mb-4">Read-only view of what each role can do. Roles marked “not provisioned” need the role sync run on the server.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {roles.map((r) => (
            <div key={r.id} className="rounded-xl border border-[#e3e5dc] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-sm">{r.name}</div>
                <div className="text-[11px] text-slate-500">{r.users} user{r.users === 1 ? '' : 's'}</div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {r.permissions.map((p) => <span key={p} className="badge badge-muted font-mono">{p}</span>)}
                {r.pending && <span className="badge badge-warn">not provisioned — run npm run roles:sync</span>}
              </div>
            </div>
          ))}
          {roles.length === 0 && !loading && <div className="text-sm text-slate-500">No roles loaded.</div>}
        </div>
      </div>
    </div>
  );
}
