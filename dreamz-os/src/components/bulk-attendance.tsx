'use client';
import { useEffect, useMemo, useState } from 'react';

export type BulkRow = { id: string; name: string; meta?: string };

const STATUSES = ['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE'] as const;
const LABEL: Record<string, string> = { PRESENT: 'Present', ABSENT: 'Absent', LATE: 'Late', HALF_DAY: 'Half day', LEAVE: 'Leave' };
const PICKED: Record<string, string> = {
  PRESENT: 'bg-[#1f6b3a] text-white border-[#1f6b3a]',
  ABSENT: 'bg-[#a4262c] text-white border-[#a4262c]',
  LATE: 'bg-[#b26a00] text-white border-[#b26a00]',
  HALF_DAY: 'bg-[#7a5a00] text-white border-[#7a5a00]',
  LEAVE: 'bg-[#2b5d8a] text-white border-[#2b5d8a]',
};

export function BulkAttendanceGrid({
  rows, date, onDateChange, existing, saveUrl, buildBody, onSaved, emptyText = 'Nothing to mark for this selection.', dateLabel, footerNote,
}: {
  rows: BulkRow[];
  date: string;
  onDateChange?: (date: string) => void;
  existing: Record<string, string>;
  saveUrl: string;
  buildBody: (date: string, marks: { id: string; status: string }[]) => any;
  onSaved: (message: string) => void;
  emptyText?: string;
  dateLabel?: string;
  footerNote?: string;
}) {
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Re-sync the picks whenever the saved records or the list of people change (e.g. date switch or after saving).
  const existingKey = useMemo(() => JSON.stringify(existing), [existing]);
  const rowKey = useMemo(() => rows.map((r) => r.id).join(','), [rows]);
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const r of rows) if (existing[r.id]) next[r.id] = existing[r.id];
    setMarks(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingKey, rowKey]);

  const marked = rows.filter((r) => marks[r.id]);

  function pick(id: string, status: string) {
    setErr('');
    setMarks((m) => ({ ...m, [id]: status }));
  }
  function markAll(status: string) {
    setErr('');
    setMarks(Object.fromEntries(rows.map((r) => [r.id, status])));
  }

  async function save() {
    if (marked.length === 0) { setErr('Pick a status for at least one person first.'); return; }
    setBusy(true); setErr('');
    try {
      const res = await fetch(saveUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(buildBody(date, marked.map((r) => ({ id: r.id, status: marks[r.id] })))) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not save attendance'); return; }
      const skipped = d.skipped ? ` · ${d.skipped} skipped (outside your scope)` : '';
      onSaved(`Attendance saved for ${d.saved ?? marked.length} ${d.saved === 1 ? 'person' : 'people'} on ${date}${skipped}.`);
    } catch {
      setErr('Could not save attendance. Check your connection and try again.');
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      {onDateChange && (
        <div className="flex items-end gap-3 flex-wrap">
          <label className="block">
            <div className="text-xs text-slate-500 mb-1">{dateLabel || 'Date'}</div>
            <input className="input" type="date" value={date} onChange={(e) => onDateChange(e.target.value)} />
          </label>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className="btn-secondary text-xs" onClick={() => markAll('PRESENT')} disabled={rows.length === 0}>Mark all present</button>
            <button type="button" className="btn-secondary text-xs" onClick={() => markAll('ABSENT')} disabled={rows.length === 0}>Mark all absent</button>
            <button type="button" className="btn-secondary text-xs" onClick={() => { setMarks({}); setErr(''); }} disabled={rows.length === 0}>Clear</button>
          </div>
        </div>
      )}
      {footerNote && <p className="text-xs text-slate-500">{footerNote}</p>}
      {err && <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded p-2" role="alert">{err}</div>}
      {rows.length === 0 ? (
        <div className="text-sm text-slate-500 py-4">{emptyText}</div>
      ) : (
        <div className="divide-y divide-[#eceee6]">
          {rows.map((r) => (
            <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-[140px]">
                <div className="text-sm font-medium">{r.name}</div>
                {r.meta && <div className="text-xs text-slate-500">{r.meta}</div>}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Attendance for ${r.name}`}>
                {STATUSES.map((s) => {
                  const active = marks[r.id] === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={active}
                      onClick={() => pick(r.id, s)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${active ? PICKED[s] : 'border-[#d7dbcf] bg-white text-[#3a3a35] hover:bg-[#f4f5ef]'}`}
                    >
                      {LABEL[s]}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap pt-1">
        <button type="button" className="btn-primary" onClick={save} disabled={busy || marked.length === 0}>
          {busy ? 'Saving…' : `Save attendance (${marked.length})`}
        </button>
        <span className="text-xs text-slate-500">Unpicked rows are left untouched.</span>
      </div>
    </div>
  );
}
