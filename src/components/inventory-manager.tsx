'use client';
import { useCallback, useEffect, useState } from 'react';

type Category = { key: string; label: string; hint: string };
type Kind = { key: string; label: string };
type Item = {
  id: string; name: string; category: string; kind: string; unit: string; quantity: number; minQuantity: number;
  location: string | null; serialNumber: string | null; notes: string | null; isActive: boolean;
  state: 'OUT' | 'LOW' | 'OK'; updatedAt: string;
};
type EmployeeOpt = { id: string; name: string; designation?: string | null };
type Summary = { totalItems: number; lowStock: number; outOfStock: number; assets: number };
type Movement = {
  id: string; type: string; quantity: number; balanceAfter: number;
  issuedTo?: { id: string; name: string } | null; issuedToName?: string | null; note?: string | null;
  createdAt: string; createdBy?: { id: string; name: string } | null;
  item?: { id: string; name: string; unit: string; category: string };
};

const STATE_BADGE: Record<string, string> = { OK: 'badge-success', LOW: 'badge-warn', OUT: 'badge-danger' };
const STATE_TEXT: Record<string, string> = { OK: 'In stock', LOW: 'Low stock', OUT: 'Out of stock' };

function categoryLabel(categories: Category[], key: string) {
  return categories.find((c) => c.key === key)?.label || key;
}
function dt(v?: string | null) {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}

export function InventoryManager() {
  const [restricted, setRestricted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<Item[]>([]);
  const [summary, setSummary] = useState<Summary>({ totalItems: 0, lowStock: 0, outOfStock: 0, assets: 0 });
  const [categories, setCategories] = useState<Category[]>([]);
  const [kinds, setKinds] = useState<Kind[]>([]);
  const [employees, setEmployees] = useState<EmployeeOpt[]>([]);

  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ name: '', category: 'STATIONERY', kind: 'CONSUMABLE', unit: 'pcs', quantity: '0', minQuantity: '0', location: '', serialNumber: '', notes: '' });

  const [editing, setEditing] = useState<Item | null>(null);
  const [action, setAction] = useState<{ item: Item; type: 'IN' | 'OUT' | 'ADJUST'; quantity: string; issuedToId: string; issuedToName: string; note: string } | null>(null);

  const [logTitle, setLogTitle] = useState('Activity log');
  const [log, setLog] = useState<Movement[]>([]);
  const [logLoading, setLogLoading] = useState(false);

  const load = useCallback(async () => {
    setErr('');
    const qs = new URLSearchParams();
    if (q.trim()) qs.set('q', q.trim());
    if (category) qs.set('category', category);
    if (lowOnly) qs.set('low', '1');
    if (showArchived) qs.set('includeInactive', '1');
    const res = await fetch(`/api/inventory?${qs.toString()}`);
    if (res.status === 401 || res.status === 403) { setRestricted(true); setLoading(false); return; }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || 'Could not load inventory.'); setLoading(false); return; }
    setItems(d.items || []); setSummary(d.summary || { totalItems: 0, lowStock: 0, outOfStock: 0, assets: 0 });
    setCategories(d.categories || []); setKinds(d.kinds || []); setEmployees(d.employees || []);
    setLoading(false);
  }, [q, category, lowOnly, showArchived]);

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  async function loadLog(item?: Item) {
    setLogLoading(true);
    const res = item ? await fetch(`/api/inventory/${item.id}/movements`) : await fetch('/api/inventory/movements?limit=100');
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      if (item) {
        setLogTitle(`Stock log — ${item.name}`);
        setLog(d.movements || []);
      } else {
        setLogTitle('Activity log — all items');
        setLog(d.movements || []);
      }
    } else { setErr(d.error || 'Could not load the stock log.'); }
    setLogLoading(false);
  }

  function note() { setMsg(''); setErr(''); }

  async function addItem(e: React.FormEvent) {
    e.preventDefault(); note(); setBusy(true);
    const res = await fetch('/api/inventory', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: addForm.name, category: addForm.category, kind: addForm.kind, unit: addForm.unit || 'pcs',
        quantity: Number(addForm.quantity || 0), minQuantity: Number(addForm.minQuantity || 0),
        location: addForm.location || undefined, serialNumber: addForm.serialNumber || undefined, notes: addForm.notes || undefined,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || 'Could not add the item.'); return; }
    setMsg(`Added "${d.item.name}" (${d.item.quantity} ${d.item.unit} in stock).`);
    setAddForm({ name: '', category: addForm.category, kind: addForm.kind, unit: 'pcs', quantity: '0', minQuantity: '0', location: '', serialNumber: '', notes: '' });
    setShowAdd(false);
    await load();
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault(); if (!editing) return; note(); setBusy(true);
    const res = await fetch(`/api/inventory/${editing.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: editing.name, category: editing.category, kind: editing.kind, unit: editing.unit, minQuantity: Number(editing.minQuantity || 0),
        location: editing.location || null, serialNumber: editing.serialNumber || null, notes: editing.notes || null, isActive: editing.isActive,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || 'Could not save the item.'); return; }
    setMsg(`Saved "${d.item.name}".`);
    setEditing(null);
    await load();
  }

  function openAction(item: Item, type: 'IN' | 'OUT' | 'ADJUST') {
    note(); setEditing(null);
    setAction({ item, type, quantity: type === 'ADJUST' ? String(item.quantity) : '', issuedToId: '', issuedToName: '', note: '' });
  }

  async function submitAction(e: React.FormEvent) {
    e.preventDefault(); if (!action) return; note(); setBusy(true);
    const res = await fetch(`/api/inventory/${action.item.id}/movements`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: action.type, quantity: Number(action.quantity || 0),
        issuedToId: action.type === 'OUT' ? (action.issuedToId || null) : undefined,
        issuedToName: action.type === 'OUT' ? (action.issuedToName || undefined) : undefined,
        note: action.note || undefined,
      }),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || 'Could not save the stock change.'); return; }
    const it: Item = d.item;
    if (d.unchanged) setMsg(`The count for "${it.name}" already matches (${it.quantity} ${it.unit}) — nothing changed.`);
    else if (action.type === 'IN') setMsg(`Stock in saved: ${action.quantity} ${it.unit} of "${it.name}" added — ${it.quantity} ${it.unit} now in stock.`);
    else if (action.type === 'OUT') setMsg(`Stock out saved: ${action.quantity} ${it.unit} of "${it.name}" issued — ${it.quantity} ${it.unit} left.`);
    else setMsg(`Count updated for "${it.name}": ${it.quantity} ${it.unit} on the shelf.`);
    setAction(null);
    await load();
    await loadLog(undefined);
  }

  if (restricted) {
    return (
      <div className="card p-6">
        <h1 className="text-xl font-bold">Inventory is restricted</h1>
        <p className="text-sm text-slate-600 mt-2">Your account does not have inventory access. Ask the Super Admin to grant <span className="font-mono">inventory.*</span> in Settings → People &amp; access.</p>
      </div>
    );
  }

  const lowBadge = (s: string) => <span className={`badge ${STATE_BADGE[s] || 'badge'}`}>{STATE_TEXT[s] || s}</span>;

  return (
    <div className="space-y-6">
      <div>
        <div className="passport-field-label">INVENTORY</div>
        <h2 className="text-2xl font-bold text-[#12203a]">Office &amp; IT Inventory</h2>
        <p className="text-sm text-[#5a6578] mt-1">Day-to-day stock for the office — stationery, pantry, cleaning and IT/digital equipment (PCs, laptops, mobiles, keyboards, headphones, wires). Every stock in, stock out and count correction is recorded with who made it and who took what.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card p-4"><div className="text-xs text-slate-500">Items tracked</div><div className="text-2xl font-bold">{summary.totalItems}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Low stock</div><div className="text-2xl font-bold text-amber-700">{summary.lowStock}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Out of stock</div><div className="text-2xl font-bold text-red-700">{summary.outOfStock}</div></div>
        <div className="card p-4"><div className="text-xs text-slate-500">Equipment / assets</div><div className="text-2xl font-bold">{summary.assets}</div></div>
      </div>

      {err && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{err}</div>}
      {msg && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800" role="status">{msg}</div>}

      <div className="card p-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[180px]">
          <label className="text-xs text-slate-500" htmlFor="inv-q">Search</label>
          <input id="inv-q" className="input w-full" placeholder="Item, serial number, location…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div>
          <label className="text-xs text-slate-500" htmlFor="inv-cat">Category</label>
          <select id="inv-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low / out of stock only</label>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
        <button type="button" className="btn-primary text-sm ml-auto" onClick={() => { note(); setAction(null); setEditing(null); setShowAdd((s) => !s); }}>{showAdd ? 'Close' : 'Add item'}</button>
      </div>

      {showAdd && (
        <form onSubmit={addItem} className="card p-5 space-y-3">
          <h3 className="font-semibold">Add an inventory item</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2"><label className="text-xs text-slate-500">Item name</label><input className="input w-full" required minLength={2} placeholder="e.g. Notebook (A4), Laptop – Dell, Headphones" value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Category</label>
              <select className="input w-full" value={addForm.category} onChange={(e) => setAddForm({ ...addForm, category: e.target.value })}>
                {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <div className="text-[11px] text-slate-500 mt-1">{categories.find((c) => c.key === addForm.category)?.hint}</div>
            </div>
            <div><label className="text-xs text-slate-500">Type</label>
              <select className="input w-full" value={addForm.kind} onChange={(e) => setAddForm({ ...addForm, kind: e.target.value })}>
                {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-slate-500">Opening stock (how many you have now)</label><input className="input w-full" type="number" min={0} step={1} value={addForm.quantity} onChange={(e) => setAddForm({ ...addForm, quantity: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Unit</label><input className="input w-full" placeholder="pcs, box, pack, bottle" value={addForm.unit} onChange={(e) => setAddForm({ ...addForm, unit: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Minimum level (low-stock alert at or below)</label><input className="input w-full" type="number" min={0} step={1} value={addForm.minQuantity} onChange={(e) => setAddForm({ ...addForm, minQuantity: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Location (optional)</label><input className="input w-full" placeholder="Reception, Store room, Lab 1…" value={addForm.location} onChange={(e) => setAddForm({ ...addForm, location: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Serial / asset tag (optional)</label><input className="input w-full" placeholder="For laptops, mobiles, PCs…" value={addForm.serialNumber} onChange={(e) => setAddForm({ ...addForm, serialNumber: e.target.value })} /></div>
            <div className="sm:col-span-2 lg:col-span-3"><label className="text-xs text-slate-500">Notes (optional)</label><input className="input w-full" placeholder="Brand, model, supplier, anything useful" value={addForm.notes} onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })} /></div>
          </div>
          <button className="btn-primary text-sm" disabled={busy}>{busy ? 'Adding…' : 'Add item'}</button>
        </form>
      )}

      {editing && (
        <form onSubmit={saveEdit} className="card border-2 border-[#141414] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Edit item <span className="text-slate-500 font-normal text-sm">({editing.quantity} {editing.unit} in stock — change stock with Stock in / Stock out / Count)</span></h3>
            <button type="button" className="btn-secondary text-xs" onClick={() => setEditing(null)}>Cancel</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2"><label className="text-xs text-slate-500">Item name</label><input className="input w-full" required minLength={2} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Category</label>
              <select className="input w-full" value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })}>
                {categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-slate-500">Type</label>
              <select className="input w-full" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value })}>
                {kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
              </select>
            </div>
            <div><label className="text-xs text-slate-500">Unit</label><input className="input w-full" value={editing.unit} onChange={(e) => setEditing({ ...editing, unit: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Minimum level</label><input className="input w-full" type="number" min={0} step={1} value={editing.minQuantity} onChange={(e) => setEditing({ ...editing, minQuantity: Number(e.target.value || 0) })} /></div>
            <div><label className="text-xs text-slate-500">Location</label><input className="input w-full" value={editing.location || ''} onChange={(e) => setEditing({ ...editing, location: e.target.value })} /></div>
            <div><label className="text-xs text-slate-500">Serial / asset tag</label><input className="input w-full" value={editing.serialNumber || ''} onChange={(e) => setEditing({ ...editing, serialNumber: e.target.value })} /></div>
            <div className="sm:col-span-2 lg:col-span-4"><label className="text-xs text-slate-500">Notes</label><input className="input w-full" value={editing.notes || ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></div>
            <label className="inline-flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={editing.isActive} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} /> Active (untick to archive — hidden from the daily list and stock actions)</label>
          </div>
          <button className="btn-primary text-sm" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
        </form>
      )}

      {action && (
        <form onSubmit={submitAction} className="card border-2 border-[#141414] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{action.type === 'IN' ? 'Stock in' : action.type === 'OUT' ? 'Stock out' : 'Adjust count'} — {action.item.name} <span className="text-slate-500 font-normal text-sm">({action.item.quantity} {action.item.unit} in stock)</span></h3>
            <button type="button" className="btn-secondary text-xs" onClick={() => setAction(null)}>Cancel</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {(['IN', 'OUT', 'ADJUST'] as const).map((t) => (
              <button key={t} type="button" className={`text-xs ${action.type === t ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAction({ ...action, type: t, quantity: t === 'ADJUST' ? String(action.item.quantity) : '', issuedToId: '', issuedToName: '', note: '' })}>
                {t === 'IN' ? 'Stock in (received)' : t === 'OUT' ? 'Stock out (issued / used)' : 'Adjust count (physical count)'}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs text-slate-500" htmlFor="inv-qty">{action.type === 'IN' ? `How many ${action.item.unit} received` : action.type === 'OUT' ? `How many ${action.item.unit} issued / used` : `Counted quantity on the shelf (${action.item.unit})`}</label>
              <input id="inv-qty" className="input w-full" type="number" min={action.type === 'ADJUST' ? 0 : 1} step={1} required value={action.quantity} onChange={(e) => setAction({ ...action, quantity: e.target.value })} />
            </div>
            {action.type === 'OUT' && (
              <>
                <div>
                  <label className="text-xs text-slate-500" htmlFor="inv-who">Issued to (staff)</label>
                  <select id="inv-who" className="input w-full" value={action.issuedToId} onChange={(e) => setAction({ ...action, issuedToId: e.target.value })}>
                    <option value="">— choose staff —</option>
                    {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}{emp.designation ? ` — ${emp.designation}` : ''}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-500" htmlFor="inv-name">…or type a name <span className="text-slate-400">(used when no staff is chosen)</span></label>
                  <input id="inv-name" className="input w-full" placeholder="e.g. Office use, Visitor, Trainer" value={action.issuedToName} onChange={(e) => setAction({ ...action, issuedToName: e.target.value })} />
                </div>
              </>
            )}
            <div className={action.type === 'OUT' ? 'sm:col-span-2' : 'sm:col-span-2 lg:col-span-3'}>
              <label className="text-xs text-slate-500" htmlFor="inv-note">Note (optional)</label>
              <input id="inv-note" className="input w-full" placeholder={action.type === 'IN' ? 'Supplier, bill number…' : action.type === 'OUT' ? 'Why it was taken, for whom…' : 'Why the count differs…'} value={action.note} onChange={(e) => setAction({ ...action, note: e.target.value })} />
            </div>
          </div>
          <button className="btn-primary text-sm" disabled={busy}>{busy ? 'Saving…' : action.type === 'IN' ? 'Save stock in' : action.type === 'OUT' ? 'Save stock out' : 'Save count'}</button>
        </form>
      )}

      <div className="card p-0 overflow-hidden">
        <div className="px-4 py-3 border-b flex items-center justify-between gap-2">
          <h3 className="font-semibold">Stock items <span className="text-xs text-slate-500 font-normal">({items.length} shown{lowOnly ? ' · low / out of stock only' : ''})</span></h3>
          <button type="button" className="btn-secondary text-xs" onClick={() => loadLog(undefined)}>Show full activity log</button>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>Item</th><th>Category</th><th>In stock</th><th>Min</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className={it.isActive ? '' : 'opacity-60'}>
                  <td className="align-top">
                    <div className="font-medium text-sm">{it.name}{!it.isActive && <span className="badge badge-muted ml-2">archived</span>}</div>
                    <div className="text-[11px] text-slate-500">
                      {it.kind === 'ASSET' ? 'Equipment / asset' : 'Daily use'}
                      {it.serialNumber ? ` · S/N ${it.serialNumber}` : ''}{it.location ? ` · ${it.location}` : ''}
                    </div>
                    {it.notes && <div className="text-[11px] text-slate-400">{it.notes}</div>}
                  </td>
                  <td className="align-top text-xs">{categoryLabel(categories, it.category)}</td>
                  <td className="align-top"><span className="font-semibold">{it.quantity}</span> <span className="text-xs text-slate-500">{it.unit}</span></td>
                  <td className="align-top text-xs text-slate-500">{it.minQuantity > 0 ? it.minQuantity : '—'}</td>
                  <td className="align-top">{lowBadge(it.state)}</td>
                  <td className="align-top">
                    <div className="flex flex-wrap gap-1">
                      {it.isActive ? (
                        <>
                          <button type="button" className="btn-secondary text-[11px] px-2 py-1" onClick={() => openAction(it, 'IN')}>Stock in</button>
                          <button type="button" className="btn-secondary text-[11px] px-2 py-1" onClick={() => openAction(it, 'OUT')}>Stock out</button>
                          <button type="button" className="btn-secondary text-[11px] px-2 py-1" onClick={() => openAction(it, 'ADJUST')}>Count</button>
                        </>
                      ) : null}
                      <button type="button" className="btn-secondary text-[11px] px-2 py-1" onClick={() => { note(); setAction(null); setShowAdd(false); setEditing(it); }}>Edit</button>
                      <button type="button" className="btn-secondary text-[11px] px-2 py-1" onClick={() => loadLog(it)}>Log</button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && items.length === 0 && (
                <tr><td colSpan={6} className="py-8 text-center text-sm text-slate-500">{q || category || lowOnly ? 'No items match these filters.' : 'No inventory items yet. Press “Add item” to start with notebooks, pantry stock, laptops or anything else the office uses.'}</td></tr>
              )}
              {loading && <tr><td colSpan={6} className="py-6 text-center text-sm text-slate-500">Loading inventory…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="px-4 py-3 border-b flex items-center justify-between gap-2">
          <h3 className="font-semibold">{logTitle}</h3>
          <button type="button" className="btn-secondary text-xs" onClick={() => loadLog(undefined)} disabled={logLoading}>{logLoading ? 'Loading…' : 'Refresh'}</button>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>When</th><th>Item</th><th>Change</th><th>Balance after</th><th>Issued to</th><th>Note</th><th>By</th></tr></thead>
            <tbody>
              {log.map((m) => (
                <tr key={m.id}>
                  <td className="text-xs whitespace-nowrap align-top">{dt(m.createdAt)}</td>
                  <td className="text-sm align-top">{m.item?.name || '—'}</td>
                  <td className="align-top"><span className={`badge ${m.type === 'IN' ? 'badge-success' : m.type === 'OUT' ? 'badge-warn' : 'badge-muted'}`}>{m.type === 'IN' ? '+' : m.type === 'OUT' ? '−' : '±'}{m.quantity}</span> <span className="text-[11px] text-slate-500">{m.item?.unit || ''}</span></td>
                  <td className="text-sm align-top">{m.balanceAfter}</td>
                  <td className="text-xs align-top">{m.issuedTo?.name || m.issuedToName || '—'}</td>
                  <td className="text-xs align-top max-w-[260px] break-words">{m.note || '—'}</td>
                  <td className="text-xs align-top">{m.createdBy?.name || '—'}</td>
                </tr>
              ))}
              {log.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-sm text-slate-500">{logLoading ? 'Loading…' : 'No stock movements yet — Stock in, Stock out and Count changes will appear here.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
