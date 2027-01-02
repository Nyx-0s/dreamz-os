'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatOfficeTime } from '@/lib/attendance-policy';

// Live team attendance board: "who's in right now".
// Visible to everyone signed in (Super Admin, MD/CEO and employees) - data comes from
// GET /api/hrms/attendance/live, which returns today's state per active employee.
// Refreshes automatically every minute and whenever the tab becomes visible again.

type LiveState = 'IN' | 'LUNCH' | 'BREAK' | 'OUT' | 'LEAVE' | 'PRESENT' | 'ABSENT' | 'NOT_MARKED';

type Person = {
  id: string;
  name: string;
  department: string | null;
  designation: string | null;
  state: LiveState;
  since: string | null;
  checkInAt: string | null;
  checkOutAt: string | null;
  hrStatus: string | null;
  isSelf: boolean;
};

type Counts = { in: number; lunch: number; break: number; out: number; leave: number; present: number; absent: number; notMarked: number; total: number };

type LiveData = { date: string; serverNow: string; meEmployeeId: string | null; counts: Counts; employees: Person[] };

const REFRESH_MS = 60_000;
const COLLAPSED_COUNT = 8;

const STYLE: Record<LiveState, { label: string; badge: string; dot: string; ring: string }> = {
  IN: { label: 'In office', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500', ring: 'bg-emerald-50 text-emerald-800' },
  LUNCH: { label: 'On lunch', badge: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500', ring: 'bg-amber-50 text-amber-800' },
  BREAK: { label: 'On break', badge: 'bg-sky-50 text-sky-800 border-sky-200', dot: 'bg-sky-500', ring: 'bg-sky-50 text-sky-800' },
  OUT: { label: 'Checked out', badge: 'bg-slate-100 text-slate-700 border-slate-200', dot: 'bg-slate-400', ring: 'bg-slate-100 text-slate-700' },
  LEAVE: { label: 'On leave', badge: 'bg-blue-50 text-blue-800 border-blue-200', dot: 'bg-blue-500', ring: 'bg-blue-50 text-blue-800' },
  PRESENT: { label: 'Present (HR)', badge: 'bg-teal-50 text-teal-800 border-teal-200', dot: 'bg-teal-500', ring: 'bg-teal-50 text-teal-800' },
  ABSENT: { label: 'Absent', badge: 'bg-red-50 text-red-800 border-red-200', dot: 'bg-red-500', ring: 'bg-red-50 text-red-800' },
  NOT_MARKED: { label: 'Not marked yet', badge: 'bg-white text-slate-600 border-slate-300 border-dashed', dot: 'bg-slate-300', ring: 'bg-white text-slate-600 border border-slate-300 border-dashed' },
};

const ORDER: LiveState[] = ['IN', 'LUNCH', 'BREAK', 'OUT', 'NOT_MARKED', 'LEAVE', 'PRESENT', 'ABSENT'];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function sinceText(p: Person): string {
  switch (p.state) {
    case 'IN': return p.since ? `since ${formatOfficeTime(p.since)}` : '';
    case 'LUNCH': return p.since ? `since ${formatOfficeTime(p.since)}` : '';
    case 'BREAK': return p.since ? `since ${formatOfficeTime(p.since)}` : '';
    case 'OUT': return p.since ? `left at ${formatOfficeTime(p.since)}` : '';
    case 'PRESENT': return 'marked by HR, no punch';
    case 'NOT_MARKED': return 'no punch yet today';
    default: return '';
  }
}

function filterKey(state: LiveState): keyof Counts | null {
  switch (state) {
    case 'IN': return 'in';
    case 'LUNCH': return 'lunch';
    case 'BREAK': return 'break';
    case 'OUT': return 'out';
    case 'NOT_MARKED': return 'notMarked';
    case 'LEAVE': return 'leave';
    case 'PRESENT': return 'present';
    case 'ABSENT': return 'absent';
    default: return null;
  }
}

function dateLabel(dateKey: string) {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return dateKey;
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function TeamAttendanceNow({ title = "Who's in right now" }: { title?: string }) {
  const [data, setData] = useState<LiveData | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await fetch('/api/hrms/attendance/live', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not load who is in right now'); return; }
      setData(d as LiveData);
      setErr('');
    } catch (e: any) {
      setErr(e?.message || 'Could not load who is in right now');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  const counts = data?.counts;
  const visible = useMemo(() => {
    const list = data?.employees || [];
    return filter === 'all' ? list : list.filter((p) => filterKey(p.state) === filter);
  }, [data, filter]);
  const shown = !showAll && filter === 'all' ? visible.slice(0, COLLAPSED_COUNT) : visible;
  const hidden = visible.length - shown.length;

  const chips: { key: string; label: string; count: number; dot: string; show: boolean }[] = counts ? [
    { key: 'all', label: 'Everyone', count: counts.total, dot: 'bg-[#7a1f2d]', show: true },
    { key: 'in', label: STYLE.IN.label, count: counts.in, dot: STYLE.IN.dot, show: true },
    { key: 'lunch', label: STYLE.LUNCH.label, count: counts.lunch, dot: STYLE.LUNCH.dot, show: true },
    { key: 'break', label: STYLE.BREAK.label, count: counts.break, dot: STYLE.BREAK.dot, show: true },
    { key: 'out', label: STYLE.OUT.label, count: counts.out, dot: STYLE.OUT.dot, show: true },
    { key: 'notMarked', label: STYLE.NOT_MARKED.label, count: counts.notMarked, dot: STYLE.NOT_MARKED.dot, show: true },
    { key: 'leave', label: STYLE.LEAVE.label, count: counts.leave, dot: STYLE.LEAVE.dot, show: counts.leave > 0 },
    { key: 'present', label: STYLE.PRESENT.label, count: counts.present, dot: STYLE.PRESENT.dot, show: counts.present > 0 },
    { key: 'absent', label: STYLE.ABSENT.label, count: counts.absent, dot: STYLE.ABSENT.dot, show: counts.absent > 0 },
  ] : [];

  return (
    <section className="card p-4 sm:p-5 min-w-0" aria-label={title}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#7a1f2d]">Live attendance</div>
          <h2 className="font-semibold text-lg sm:text-xl tracking-tight mt-0.5">{title}</h2>
          {data && (
            <p className="text-xs text-slate-500 mt-0.5">
              {dateLabel(data.date)}
              {counts && <> · {counts.in + counts.lunch + counts.break} of {counts.total} in the office right now</>}
              {' '}· updated {formatOfficeTime(data.serverNow)}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          disabled={refreshing}
          className="btn-secondary shrink-0 inline-flex items-center gap-1.5 min-h-[38px] disabled:opacity-60"
          title="Refresh now"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={refreshing ? 'animate-spin' : ''}>
            <path d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4" />
          </svg>
          Refresh
        </button>
      </div>

      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5 mt-3" role="alert">{err}</div>}
      {loading && !data && <div className="text-sm text-slate-500 mt-4">Loading who is in right now...</div>}

      {data && counts && (
        <>
          <div className="flex flex-wrap gap-1.5 sm:gap-2 mt-3.5">
            {chips.filter((c) => c.show).map((c) => {
              const active = filter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => { setFilter(c.key); setShowAll(false); }}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium transition-colors min-h-[34px] ${active ? 'bg-[#171714] text-white border-[#171714]' : 'bg-white text-slate-700 border-[#e3dccb] hover:border-[#b9ad93]'}`}
                >
                  <span className={`h-2 w-2 rounded-full ${c.dot} ${active && c.key !== 'all' ? 'ring-2 ring-white/60' : ''}`} aria-hidden="true" />
                  <span>{c.label}</span>
                  <span className={`tabular-nums font-semibold ${active ? 'text-white' : 'text-[#171714]'}`}>{c.count}</span>
                </button>
              );
            })}
          </div>

          {shown.length > 0 ? (
            <ul className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 min-[1500px]:grid-cols-3 gap-2">
              {shown.map((p) => {
                const st = STYLE[p.state] || STYLE.NOT_MARKED;
                const sub = sinceText(p);
                return (
                  <li key={p.id} className={`flex items-center gap-3 rounded-xl border p-2.5 min-w-0 ${p.isSelf ? 'border-[#7a1f2d]/35 bg-[#fbf7ee]' : 'border-[#e8e2d4] bg-white'}`}>
                    <span className={`h-9 w-9 shrink-0 rounded-full inline-flex items-center justify-center text-xs font-bold ${st.ring}`} aria-hidden="true">{initials(p.name)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-semibold text-[#1b1b18] truncate" title={p.name}>{p.name}</span>
                        {p.isSelf && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[#7a1f2d] border border-[#7a1f2d]/30 rounded px-1">You</span>}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {[p.designation, p.department].filter(Boolean).join(' · ') || 'Team member'}
                      </div>
                      {sub && <div className="text-[11px] text-slate-600 mt-0.5 truncate">{sub}</div>}
                    </div>
                    <span className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${st.badge}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} aria-hidden="true" />
                      {st.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="text-sm text-slate-500 mt-4">
              {data.employees.length === 0
                ? 'No active employee records yet. Add employees in HRMS and their live status will appear here.'
                : 'Nobody is in this state right now.'}
            </div>
          )}

          {(hidden > 0 || (showAll && visible.length > COLLAPSED_COUNT)) && (
            <div className="mt-3 flex items-center gap-3 flex-wrap">
              {hidden > 0 ? (
                <button type="button" className="text-xs font-medium underline underline-offset-2 text-[#7a1f2d]" onClick={() => setShowAll(true)}>
                  Show all {visible.length}
                </button>
              ) : (
                <button type="button" className="text-xs font-medium underline underline-offset-2 text-[#7a1f2d]" onClick={() => setShowAll(false)}>
                  Show fewer
                </button>
              )}
            </div>
          )}
          <p className="text-[11px] text-slate-400 mt-2.5">
            Status comes from each person&apos;s own punches, lunch/break marks and approved leave. Updates every minute.
          </p>
        </>
      )}
    </section>
  );
}
