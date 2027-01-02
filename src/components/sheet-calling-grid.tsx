'use client';
// Google-Sheets-style calling grid for an open lead sheet.
// Telecallers work the sheet directly in the CRM: press Call (opens the phone dialer and logs the
// call), set the lead status, type a remark, pick a follow-up date, and edit any sheet cell.
// Everything saves automatically through /api/lead-sheets/[id]/rows/[rowId] (and /call).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  LEAD_STATUS_OPTIONS, LEAD_STATUS_TONE, followUpIsoToInput, istDateKey, pickPhone, todayIstKey,
  type SheetWorkRow,
} from '@/lib/lead-sheet-work';

type Props = {
  sheetId: string;
  columns: string[];
  rows: SheetWorkRow[];
  canOpenCrm: boolean;
  onRowChange: (rowId: string, patch: Partial<SheetWorkRow>) => void;
};

type SaveState = 'saving' | 'saved';
type RowMsg = { type: 'ok' | 'err'; text: string };

function hexColor(x?: string) {
  return x && /^#[0-9a-fA-F]{6}$/.test(x) ? x : undefined;
}

function fmtWhen(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function fmtDay(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />
    </svg>
  );
}

/** Small inline "Saving… / Saved ✓" label. */
function SaveTag({ state }: { state?: SaveState }) {
  if (!state) return null;
  return <span className={`text-[10px] leading-none whitespace-nowrap ${state === 'saved' ? 'text-emerald-700' : 'text-slate-400'}`}>{state === 'saved' ? 'Saved ✓' : 'Saving…'}</span>;
}

/** Editable sheet cell: click to edit, Enter or blur saves, Esc cancels. */
function CellEditor({ value, bg, fg, onSave }: { value: string; bg?: string; fg?: string; onSave: (next: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  const style = { ...(bg ? { backgroundColor: bg } : {}), ...(fg ? { color: fg } : {}) };
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEditing(false); if (draft !== value) onSave(draft); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
          if (e.key === 'Escape') { setDraft(value); setEditing(false); }
        }}
        className="w-full min-w-[80px] rounded px-1 -mx-1 text-sm outline-none ring-2 ring-[#b99b3d] bg-white text-[#141414]"
        style={fg ? { color: fg } : undefined}
        aria-label="Edit cell"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => { setDraft(value); setEditing(true); }}
      className="block w-full text-left text-sm whitespace-pre-wrap break-words rounded px-1 -mx-1 hover:bg-black/[0.04] focus:bg-black/[0.04] focus:outline-none"
      style={style}
      title="Click to edit this cell"
    >
      {value || <span className={bg ? 'opacity-60' : 'text-slate-300'}>—</span>}
    </button>
  );
}

/** Remark box with auto-save: saves ~0.9 s after typing stops and on blur. */
function RemarkBox({ row, state, onSave }: { row: SheetWorkRow; state?: SaveState; onSave: (text: string) => Promise<boolean> }) {
  const serverValue = row.remark || '';
  const [text, setText] = useState(serverValue);
  const [dirty, setDirty] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedRef = useRef(serverValue);
  const textRef = useRef(serverValue);
  textRef.current = text;

  // Server value changed from outside (reload, another save) while the user is not editing.
  useEffect(() => {
    if (!dirty && serverValue !== textRef.current) {
      savedRef.current = serverValue;
      setText(serverValue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverValue]);

  const flush = useCallback(async (value: string) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (value.trim() === savedRef.current.trim()) { setDirty(false); return; }
    const ok = await onSave(value);
    if (ok) { savedRef.current = value; setDirty(false); }
  }, [onSave]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Only show "who · when" while there actually is a saved remark (clearing a remark wipes it too).
  const hasRemark = !!serverValue.trim();
  const who = hasRemark ? row.remarkBy?.name || null : null;
  const when = hasRemark && row.remarkAt ? fmtWhen(row.remarkAt) : null;
  return (
    <div className="w-full">
      <textarea
        value={text}
        onChange={(e) => {
          const v = e.target.value;
          setText(v);
          setDirty(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => { flush(v); }, 900);
        }}
        onBlur={(e) => { flush(e.target.value); }}
        placeholder="Type remark…"
        rows={Math.min(8, Math.max(2, Math.ceil(text.length / 16)))}
        className="input w-full min-h-[44px] text-sm leading-snug resize-y py-1.5"
        aria-label="Remark"
      />
      <div className="flex items-center justify-between gap-2 mt-1 min-h-[14px]">
        <span className="text-[10px] text-slate-500 truncate" title={who && when ? `${who} · ${when}` : undefined}>
          {dirty ? 'Not saved yet…' : (who || when) ? `${who || 'Saved'}${when ? ` · ${when}` : ''}` : ''}
        </span>
        <SaveTag state={state} />
      </div>
    </div>
  );
}

export function SheetCallingGrid({ sheetId, columns, rows, canOpenCrm, onRowChange }: Props) {
  const [saving, setSaving] = useState<Record<string, SaveState>>({});
  const [rowMsg, setRowMsg] = useState<Record<string, RowMsg>>({});
  const [filter, setFilter] = useState('ALL');
  const [openRow, setOpenRow] = useState<Record<string, boolean>>({});
  const [today, setToday] = useState(() => todayIstKey());
  const msgTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    const t = setInterval(() => setToday(todayIstKey()), 60_000);
    return () => {
      clearInterval(t);
      for (const id of Object.keys(msgTimers.current)) clearTimeout(msgTimers.current[id]);
    };
  }, []);

  // Keep the work columns first on screen, with the name and phone columns of the sheet right after them.
  const orderedColumns = useMemo(() => {
    const nameCol = columns.find((c) => /^(name|full ?name|lead ?name|customer ?name|student ?name|client ?name)$/i.test(c.trim()))
      || columns.find((c) => /name|lead|contact/i.test(c));
    const phoneCol = columns.find((c) => /phone|mobile|whatsapp|cell/i.test(c))
      || columns.find((c) => /number|contact/i.test(c));
    const head = [nameCol, phoneCol].filter((c, i, a): c is string => !!c && a.indexOf(c) === i);
    return [...head, ...columns.filter((c) => !head.includes(c))];
  }, [columns]);

  const nameColumn = useMemo(
    () => columns.find((c) => /^(name|full ?name|lead ?name|customer ?name|student ?name|client ?name)$/i.test(c.trim()))
      || columns.find((c) => /name|lead|contact/i.test(c)) || null,
    [columns],
  );

  const setFieldSaving = useCallback((key: string, state: SaveState | null) => {
    setSaving((prev) => {
      const next = { ...prev };
      if (state) next[key] = state; else delete next[key];
      return next;
    });
  }, []);

  const showMsg = useCallback((rowId: string, msg: RowMsg) => {
    setRowMsg((prev) => ({ ...prev, [rowId]: msg }));
    if (msgTimers.current[rowId]) clearTimeout(msgTimers.current[rowId]);
    msgTimers.current[rowId] = setTimeout(() => {
      setRowMsg((prev) => {
        if (!prev[rowId]) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }, msg.type === 'ok' ? 3500 : 7000);
  }, []);

  const save = useCallback(async (row: SheetWorkRow, body: Record<string, unknown>, field: string): Promise<boolean> => {
    const key = `${row.id}|${field}`;
    setFieldSaving(key, 'saving');
    setRowMsg((prev) => (prev[row.id]?.type === 'err' ? (() => { const n = { ...prev }; delete n[row.id]; return n; })() : prev));
    try {
      const res = await fetch(`/api/lead-sheets/${sheetId}/rows/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not save');
      if (d.row) onRowChange(row.id, d.row as Partial<SheetWorkRow>);
      setFieldSaving(key, 'saved');
      setTimeout(() => setSaving((prev) => (prev[key] === 'saved' ? (() => { const n = { ...prev }; delete n[key]; return n; })() : prev)), 1500);
      return true;
    } catch (e: any) {
      setFieldSaving(key, null);
      showMsg(row.id, { type: 'err', text: e?.message || 'Could not save — check your connection and try again.' });
      return false;
    }
  }, [sheetId, onRowChange, setFieldSaving, showMsg]);

  async function changeStatus(row: SheetWorkRow, value: string) {
    const lead = row.lead;
    if (!lead || lead.archived || value === lead.status) return;
    onRowChange(row.id, { lead: { ...lead, status: value } }); // optimistic
    const ok = await save(row, { status: value }, 'status');
    if (!ok) onRowChange(row.id, { lead }); // put the old status back
  }

  async function changeFollowUp(row: SheetWorkRow, value: string) {
    await save(row, { followUpAt: value || null }, 'followup');
  }

  async function changeCell(row: SheetWorkRow, column: string, value: string) {
    const prevData = { ...(row.data || {}) };
    onRowChange(row.id, { data: { ...prevData, [column]: value } }); // optimistic
    const ok = await save(row, { data: { [column]: value } }, `cell:${column}`);
    if (!ok) onRowChange(row.id, { data: prevData });
  }

  async function logCall(row: SheetWorkRow, phoneValue: string) {
    try {
      const res = await fetch(`/api/lead-sheets/${sheetId}/rows/${row.id}/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: phoneValue }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Could not log the call');
      if (d.row) onRowChange(row.id, d.row as Partial<SheetWorkRow>);
      showMsg(row.id, { type: 'ok', text: d.message || 'Call recorded in CRM.' });
    } catch (e: any) {
      showMsg(row.id, { type: 'err', text: e?.message || 'Call could not be logged.' });
    }
  }

  // ---- filter chips ----
  const filterChips = useMemo(() => {
    const count = (fn: (r: SheetWorkRow) => boolean) => rows.filter(fn).length;
    const chips: { key: string; label: string; n: number }[] = [
      { key: 'ALL', label: 'All', n: rows.length },
      { key: 'NOT_CALLED', label: 'Not called', n: count((r) => !(r.callCount || 0)) },
      { key: 'CALLED', label: 'Called', n: count((r) => (r.callCount || 0) > 0) },
      ...LEAD_STATUS_OPTIONS.map((s) => ({ key: `status:${s.value}`, label: s.label, n: count((r) => (r.lead?.status || '') === s.value) })),
    ];
    return chips.filter((c) => c.key === 'ALL' || c.n > 0);
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (filter === 'ALL') return rows;
    if (filter === 'CALLED') return rows.filter((r) => (r.callCount || 0) > 0);
    if (filter === 'NOT_CALLED') return rows.filter((r) => !(r.callCount || 0));
    if (filter.startsWith('status:')) {
      const want = filter.slice('status:'.length);
      return rows.filter((r) => (r.lead?.status || '') === want);
    }
    return rows;
  }, [rows, filter]);

  if (rows.length === 0) {
    return <div className="text-sm text-slate-500 py-6">This sheet has no rows.</div>;
  }

  const statusSelect = (row: SheetWorkRow) => {
    const lead = row.lead;
    const disabled = !lead || lead.archived;
    const current = lead?.status || '';
    const options = LEAD_STATUS_OPTIONS.some((o) => o.value === current) || !current
      ? LEAD_STATUS_OPTIONS
      : [...LEAD_STATUS_OPTIONS, { value: current as any, label: current.charAt(0) + current.slice(1).toLowerCase() }];
    return (
      <div className="flex items-center gap-1.5 min-w-0">
        <select
          className="input py-1 text-xs w-full md:w-[132px]"
          value={current}
          disabled={disabled}
          onChange={(e) => changeStatus(row, e.target.value)}
          aria-label="Lead status"
          title={!lead ? 'This row is not linked to a CRM lead' : lead.archived ? 'This lead is archived in CRM' : 'Update the lead status'}
        >
          {!current && <option value="">No status</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <SaveTag state={saving[`${row.id}|status`]} />
      </div>
    );
  };

  const followUpControl = (row: SheetWorkRow) => {
    const lead = row.lead;
    const disabled = !lead || lead.archived;
    const iso = lead?.nextFollowUpAt || null;
    const day = istDateKey(iso);
    const overdue = !!day && day < today;
    const isToday = !!day && day === today;
    return (
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            className="input py-1 text-xs w-full md:w-[130px]"
            value={followUpIsoToInput(iso)}
            disabled={disabled}
            onChange={(e) => changeFollowUp(row, e.target.value)}
            aria-label="Follow-up date"
            title={disabled ? 'Follow-up dates live on the CRM lead' : 'Next follow-up date'}
          />
          <SaveTag state={saving[`${row.id}|followup`]} />
        </div>
        {day && (
          <div className={`text-[10px] mt-0.5 ${overdue ? 'text-red-600 font-medium' : isToday ? 'text-amber-700 font-medium' : 'text-slate-500'}`}>
            {overdue ? `Overdue · ${fmtDay(iso)}` : isToday ? 'Today' : fmtDay(iso)}
          </div>
        )}
      </div>
    );
  };

  const callControl = (row: SheetWorkRow, compact = false) => {
    const phone = pickPhone(row.data as Record<string, unknown>);
    const leadPhone = row.lead?.person?.phone || '';
    const value = phone.value || leadPhone;
    const dial = phone.dial || (leadPhone ? leadPhone.replace(/[^\d+]/g, '') : '');
    const count = row.callCount || 0;
    return (
      <div className={compact ? '' : 'min-w-[138px]'}>
        {dial ? (
          <a
            href={`tel:${dial}`}
            onClick={() => { void logCall(row, value); }}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1f6f43] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#185a36] focus:outline-none focus:ring-2 focus:ring-[#1f6f43]/40 whitespace-nowrap"
            title={`Call ${value} and record it in the CRM`}
          >
            <PhoneIcon /> Call
          </a>
        ) : (
          <span className="text-xs text-slate-400">No phone</span>
        )}
        {value && <div className="text-[11px] text-slate-600 mt-1 break-all leading-tight">{value}</div>}
        <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">
          {count > 0 ? `Called ${count}×${row.calledAt ? ` · last ${fmtWhen(row.calledAt)}` : ''}` : 'Not called yet'}
        </div>
      </div>
    );
  };

  const crmCell = (row: SheetWorkRow) => {
    const lead = row.lead;
    if (!lead) return <span className="text-xs text-slate-400">Not linked</span>;
    return (
      <div className="space-y-0.5">
        <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${LEAD_STATUS_TONE[lead.status] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
          {lead.archived ? 'Archived' : lead.status}
        </span>
        <div className="text-[10px] text-slate-400">{lead.vertical}{lead.owner?.name ? ` · ${lead.owner.name}` : ''}</div>
        {canOpenCrm && !lead.archived && (
          <Link className="block text-xs text-brand-700 hover:underline whitespace-nowrap" href={`/leads/${lead.id}`}>Open in CRM</Link>
        )}
      </div>
    );
  };

  const rowMessage = (row: SheetWorkRow) => {
    const m = rowMsg[row.id];
    if (!m) return null;
    return (
      <div className={`text-[11px] rounded px-2 py-1 mt-1 ${m.type === 'ok' ? 'text-emerald-800 bg-emerald-50 border border-emerald-100' : 'text-red-700 bg-red-50 border border-red-100'}`}>
        {m.text}
      </div>
    );
  };

  const remarkControl = (row: SheetWorkRow) => (
    <RemarkBox
      row={row}
      state={saving[`${row.id}|remark`]}
      onSave={(text) => save(row, { remark: text }, 'remark')}
    />
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter rows">
          {filterChips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              className={`rounded-full border px-2.5 py-1 text-xs ${filter === c.key ? 'bg-[#1d1d1a] text-white border-[#1d1d1a]' : 'bg-white text-slate-700 border-[#e3e5dc] hover:bg-[#f6f5ef]'}`}
              aria-pressed={filter === c.key}
            >
              {c.label} <span className={filter === c.key ? 'text-white/70' : 'text-slate-400'}>{c.n}</span>
            </button>
          ))}
        </div>
        <div className="text-[11px] text-slate-500">
          Call opens your phone dialer and records the call. Status, remark, follow-up and cell edits save by themselves.
        </div>
      </div>

      {/* ---------- Desktop / tablet: sheet-style table ---------- */}
      <div className="hidden md:block overflow-x-auto border rounded">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-[#f7f6f0] text-left text-xs text-slate-600">
              <th className="px-2 py-2 font-semibold whitespace-nowrap border-b border-r border-[#e6e7df] w-[44px]">#</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap border-b border-r border-[#e6e7df] w-[160px]">Status</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap border-b border-r border-[#e6e7df] w-[230px]">Remark</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap border-b border-r border-[#e6e7df] w-[150px]">Follow-up</th>
              <th className="px-2 py-2 font-semibold whitespace-nowrap border-b border-r border-[#e6e7df]">Call</th>
              {orderedColumns.map((c) => (
                <th key={c} className="px-2 py-2 font-semibold whitespace-nowrap border-b border-r border-[#e6e7df] align-top min-w-[140px]">{c}</th>
              ))}
              <th className="px-2 py-2 font-semibold whitespace-nowrap border-b border-[#e6e7df] min-w-[110px]">CRM lead</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((r) => (
              <tr key={r.id} className="align-top border-b border-[#eef0e8] last:border-b-0">
                <td className="px-2 py-2 text-xs text-slate-400 border-r border-[#eef0e8]">{r.rowIndex + 2}</td>
                <td className="px-2 py-2 border-r border-[#eef0e8]">{statusSelect(r)}</td>
                <td className="px-2 py-2 border-r border-[#eef0e8]">{remarkControl(r)}{rowMessage(r)}</td>
                <td className="px-2 py-2 border-r border-[#eef0e8]">{followUpControl(r)}</td>
                <td className="px-2 py-2 border-r border-[#eef0e8]">{callControl(r)}</td>
                {orderedColumns.map((c) => {
                  const v = String(r.data?.[c] ?? '');
                  const bg = hexColor(r.format?.bg?.[c]);
                  const fg = hexColor(r.format?.fg?.[c]);
                  return (
                    <td key={c} style={bg ? { backgroundColor: bg } : undefined} className="px-2 py-1.5 align-top text-sm min-w-[140px] max-w-[280px] border-r border-[#eef0e8]">
                      <CellEditor
                        value={v}
                        bg={bg}
                        fg={fg}
                        onSave={(next) => { void changeCell(r, c, next); }}
                      />
                    </td>
                  );
                })}
                <td className="px-2 py-2 align-top min-w-[110px]">{crmCell(r)}</td>
              </tr>
            ))}
            {visibleRows.length === 0 && (
              <tr><td colSpan={orderedColumns.length + 6} className="py-6 text-center text-slate-500">No rows match this filter on this page.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ---------- Phones: one card per lead row ---------- */}
      <div className="md:hidden space-y-3">
        {visibleRows.map((r) => {
          const name = (nameColumn ? String(r.data?.[nameColumn] ?? '') : '') || r.lead?.person?.name || `Row ${r.rowIndex + 2}`;
          const isOpen = !!openRow[r.id];
          const lead = r.lead;
          return (
            <div key={r.id} className="rounded-lg border border-[#e6e7df] bg-white p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[#171714] break-words">{name}</div>
                  <div className="text-[11px] text-slate-500">Row {r.rowIndex + 2}{lead?.vertical ? ` · ${lead.vertical}` : ''}</div>
                </div>
                <span className={`shrink-0 inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${LEAD_STATUS_TONE[lead?.status || ''] || 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                  {lead ? (lead.archived ? 'Archived' : lead.status) : 'Not linked'}
                </span>
              </div>

              <div className="flex items-start justify-between gap-3">
                {callControl(r, true)}
                <div className="min-w-0 flex-1">{statusSelect(r)}</div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">Remark</div>
                {remarkControl(r)}
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">Follow-up</div>
                {followUpControl(r)}
              </div>

              {rowMessage(r)}

              <button
                type="button"
                onClick={() => setOpenRow((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
                className="w-full rounded-md border border-[#e3e5dc] bg-[#fbfaf6] px-2 py-1.5 text-xs font-medium text-[#4a4634]"
                aria-expanded={isOpen}
              >
                {isOpen ? 'Hide sheet details ▴' : `Sheet details (${orderedColumns.length} columns) ▾`}
              </button>

              {isOpen && (
                <div className="space-y-2 border-t border-[#eef0e8] pt-2">
                  {orderedColumns.map((c) => {
                    const v = String(r.data?.[c] ?? '');
                    const bg = hexColor(r.format?.bg?.[c]);
                    const fg = hexColor(r.format?.fg?.[c]);
                    return (
                      <div key={c} className="grid grid-cols-[92px_1fr] gap-2 items-start rounded px-1 py-0.5" style={bg ? { backgroundColor: bg } : undefined}>
                        <div className="text-[11px] text-slate-500 break-words pt-0.5">{c}</div>
                        <div className="min-w-0">
                          <CellEditor value={v} bg={bg} fg={fg} onSave={(next) => { void changeCell(r, c, next); }} />
                        </div>
                      </div>
                    );
                  })}
                  {canOpenCrm && lead && !lead.archived && (
                    <Link className="inline-block text-xs text-brand-700 hover:underline" href={`/leads/${lead.id}`}>Open in CRM →</Link>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {visibleRows.length === 0 && (
          <div className="py-6 text-center text-sm text-slate-500">No rows match this filter on this page.</div>
        )}
      </div>
    </div>
  );
}
