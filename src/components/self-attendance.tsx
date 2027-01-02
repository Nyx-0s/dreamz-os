'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ARRIVAL_UNTIL_MIN, BREAK_ALLOWANCE_MIN, DEPARTURE_FROM_MIN, DEPARTURE_UNTIL_MIN, LUNCH_ALLOWANCE_MIN,
  OFFICE_START_MIN, REQUIRED_NET_MIN, REQUIRED_SPAN_MIN, formatMinutes, formatOfficeMinute,
  formatOfficeTime, officeMinutesOfDay,
} from '@/lib/attendance-policy';
import {
  DEFAULT_OFFICE_LABEL, DEFAULT_OFFICE_LAT, DEFAULT_OFFICE_LNG, DEFAULT_OFFICE_RADIUS_M,
  evaluatePunchLocation, normalisePunchLocation,
  type GeofenceEvaluation, type OfficeGeofence, type PunchLocation,
} from '@/lib/attendance-geo';

type Action = 'IN' | 'OUT' | 'LUNCH_START' | 'LUNCH_END' | 'BREAK_START' | 'BREAK_END';
type GeoReading = {
  status: 'locating' | 'ready' | 'denied' | 'unavailable' | 'unsupported' | 'error';
  loc?: PunchLocation;
  at?: number;
  message?: string;
};

const FALLBACK_GEOFENCE: OfficeGeofence = {
  lat: DEFAULT_OFFICE_LAT, lng: DEFAULT_OFFICE_LNG, radiusM: DEFAULT_OFFICE_RADIUS_M, label: DEFAULT_OFFICE_LABEL,
};

function metresAway(distanceM: number | null | undefined): string {
  if (distanceM == null || !Number.isFinite(distanceM)) return '';
  return distanceM < 1 ? 'less than 1 m' : `about ${Math.round(distanceM)} m`;
}

// Live numbers recomputed in the browser from the server's timestamps, so the timers keep
// moving between refreshes (and include a lunch/break that is currently running).
function liveTotals(t: any, nowMs: number) {
  const inAt = t.checkInAt ? new Date(t.checkInAt).getTime() : null;
  const outAt = t.checkOutAt ? new Date(t.checkOutAt).getTime() : null;
  const end = outAt ?? nowMs;
  const span = inAt != null ? Math.max(0, Math.round((end - inAt) / 60000)) : 0;
  const bucket = (sessions: any[]) => {
    let used = 0, marks = 0;
    for (const s of sessions || []) {
      const sMs = new Date(s.startedAt).getTime();
      const eMs = s.endedAt ? new Date(s.endedAt).getTime() : nowMs;
      used += Math.max(0, Math.round((Math.min(eMs, end) - sMs) / 60000));
      marks += s.endedAt ? 2 : 1;
    }
    return { used, marks };
  };
  const lunch = bucket(t.lunch?.sessions);
  const brk = bucket(t.break?.sessions);
  const net = inAt != null ? Math.max(0, span - Math.min(span, lunch.used + brk.used)) : 0;
  return { inAt, outAt, span, lunchUsed: lunch.used, lunchMarks: lunch.marks, breakUsed: brk.used, breakMarks: brk.marks, net };
}

function Check({ state }: { state: 'ok' | 'fail' | 'pending' }) {
  const cls = state === 'ok' ? 'text-green-700 bg-green-50 border-green-200' : state === 'fail' ? 'text-red-700 bg-red-50 border-red-200' : 'text-slate-400 bg-slate-50 border-slate-200';
  return <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${cls}`} aria-label={state}>{state === 'ok' ? '✓' : state === 'fail' ? '✗' : '•'}</span>;
}

export function SelfAttendance({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<Action | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [geo, setGeo] = useState<GeoReading>({ status: 'locating' });
  // While a location read is running, background checks do not start another one.
  const locatingRef = useRef(false);
  // Every read gets a sequence number; a slow, older read never overwrites a newer result on screen.
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/hrms/attendance/self');
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not load attendance'); return; }
      setData(d);
    } catch (e: any) { setErr(e.message || 'Could not load attendance'); }
  }, []);

  // Ask the browser for the current position. Phones often report a coarse first fix (±300 m or
  // more) and only sharpen it over the next few seconds, so instead of a single getCurrentPosition
  // we watch the position and keep the most accurate reading: the moment the phone reports a good
  // fix (≤ goodAccuracyM) we stop early, otherwise we keep the best fix collected before the
  // time limit runs out. Resolves with the reading (or the reason it failed) so a punch press can
  // wait for a fresh fix before calling the API.
  const readLocation = useCallback((maximumAge = 0, opts: { maxWaitMs?: number; goodAccuracyM?: number } = {}): Promise<{ loc: PunchLocation | null; error?: GeoReading }> => {
    const isPunch = maximumAge === 0;
    // A background refresh never stacks on top of a read that is already running.
    if (!isPunch && locatingRef.current) return Promise.resolve({ loc: null });
    const maxWaitMs = opts.maxWaitMs ?? (isPunch ? 20_000 : 12_000);
    const goodAccuracyM = opts.goodAccuracyM ?? (isPunch ? 35 : 50);
    const seq = ++seqRef.current;
    locatingRef.current = true;
    return new Promise((resolve) => {
      const unsupported: GeoReading = { status: 'unsupported', message: 'This browser does not support location. Open Dreamz OS in Chrome or Safari with location turned on.' };
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        locatingRef.current = false;
        setGeo(unsupported);
        resolve({ loc: null, error: unsupported });
        return;
      }
      if (isPunch) setGeo({ status: 'locating' });
      else setGeo((prev) => (prev.status === 'ready' ? prev : { status: 'locating' }));

      let best: PunchLocation | null = null;
      let done = false;
      let watchId: number | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let lastError: GeoReading | null = null;

      const finish = (result: { loc: PunchLocation | null; error?: GeoReading }) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        if (watchId != null) { try { navigator.geolocation.clearWatch(watchId); } catch { /* ignore */ } }
        if (seq === seqRef.current) {
          locatingRef.current = false;
          if (result.loc) setGeo({ status: 'ready', loc: result.loc, at: Date.now() });
          else if (result.error) setGeo(result.error);
        }
        resolve(result);
      };

      const consider = (pos: GeolocationPosition) => {
        const loc = normalisePunchLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        if (!loc) return;
        if (!best || (loc.accuracy ?? Infinity) < (best.accuracy ?? Infinity)) best = loc;
        if ((best.accuracy ?? Infinity) <= goodAccuracyM) finish({ loc: best });
      };

      try {
        watchId = navigator.geolocation.watchPosition(
          consider,
          (e) => {
            if (e.code === 1) {
              // Permission blocked: no point waiting for the timer.
              finish({ loc: null, error: { status: 'denied', message: 'Location is blocked for this site. Allow location access in your browser settings, then press Refresh.' } });
              return;
            }
            // Unavailable / timed out: remember why, but keep the watch running (a fix may still arrive).
            if (e.code === 2) lastError = { status: 'unavailable', message: 'Location is unavailable. Turn on GPS / location services and try again.' };
            else if (e.code === 3) lastError = { status: 'error', message: 'The location check timed out. Move near a window or step outside, then press Refresh.' };
            else lastError = { status: 'error', message: 'Could not get your location. Turn on GPS and try again.' };
            if (e.code === 2 && !best) {
              // GPS is switched off entirely — waiting will not help.
              finish({ loc: null, error: lastError });
            }
          },
          { enableHighAccuracy: true, timeout: maxWaitMs, maximumAge: Math.max(0, maximumAge) },
        );
      } catch {
        finish({ loc: null, error: { status: 'error', message: 'Could not get your location. Turn on GPS and try again.' } });
        return;
      }

      // Time limit: keep the best fix seen so far, or report why nothing usable arrived.
      timer = setTimeout(() => {
        if (best) finish({ loc: best });
        else finish({ loc: null, error: lastError || { status: 'error', message: 'The location check timed out. Stand near a window or step outside, then press Refresh.' } });
      }, maxWaitMs + 1000);
    });
  }, []);

  useEffect(() => { load(); }, [load]);
  // Refresh from the server every minute and tick the clock every 15 seconds.
  useEffect(() => {
    const refresh = setInterval(load, 60_000);
    const tick = setInterval(() => setNowMs(Date.now()), 15_000);
    return () => { clearInterval(refresh); clearInterval(tick); };
  }, [load]);

  // Live location for the attendance card (only once the account has a linked employee).
  // Refreshed while the page is visible so the in-range / out-of-range status stays current.
  const linked = !!data?.linked;
  useEffect(() => {
    if (!linked) return;
    readLocation(60_000);
    const every = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') readLocation(60_000);
    }, 45_000);
    return () => clearInterval(every);
  }, [linked, readLocation]);

  // A coarse first fix usually sharpens within seconds — while the phone reports low accuracy,
  // keep re-reading automatically (every 8 s, only when the tab is visible) until it improves.
  const liveGeofence: OfficeGeofence = data?.today?.geofence || FALLBACK_GEOFENCE;
  const liveEval = linked && geo.status === 'ready' && geo.loc ? evaluatePunchLocation(geo.loc, liveGeofence) : null;
  const liveLowAccuracy = !!liveEval && !liveEval.allowed && liveEval.code === 'LOW_ACCURACY';
  const geoAt = geo.at || 0;
  useEffect(() => {
    if (!linked || !liveLowAccuracy) return;
    const timer = setTimeout(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') readLocation(0, { maxWaitMs: 12_000, goodAccuracyM: 40 });
    }, 8_000);
    return () => clearTimeout(timer);
  }, [linked, liveLowAccuracy, geoAt, readLocation]);

  if (!data) {
    return <div className="card p-5 text-sm text-slate-500">{err || 'Loading today\'s attendance…'}</div>;
  }
  if (!data.linked) {
    return (
      <div className="card p-5">
        <h2 className="font-semibold">Today&apos;s attendance</h2>
        <p className="text-sm text-slate-600 mt-2">{data.message || 'No employee profile is linked to this account.'}</p>
      </div>
    );
  }

  const t = data.today;
  const L = liveTotals(t, nowMs);
  // The employee's own timing rules (custom shift start or the standard 9:00 AM day), computed by the server.
  const rules = t.rules || {};
  const shiftStartMin = typeof rules.shiftStartMin === 'number' ? rules.shiftStartMin : OFFICE_START_MIN;
  const arrivalFromMin = typeof rules.arrivalFromMin === 'number' ? rules.arrivalFromMin : OFFICE_START_MIN;
  const arrivalUntilMin = typeof rules.arrivalUntilMin === 'number' ? rules.arrivalUntilMin : ARRIVAL_UNTIL_MIN;
  const requiredSpanMin = typeof rules.requiredSpanMin === 'number' ? rules.requiredSpanMin : REQUIRED_SPAN_MIN;
  const requiredNetMin = typeof rules.requiredNetMin === 'number' ? rules.requiredNetMin : REQUIRED_NET_MIN;
  const isDefaultShift = typeof rules.isDefault === 'boolean' ? rules.isDefault : shiftStartMin === OFFICE_START_MIN;
  const shiftLabel = formatOfficeMinute(shiftStartMin);
  const arrivalFromLabel = formatOfficeMinute(arrivalFromMin);
  const arrivalUntilLabel = formatOfficeMinute(arrivalUntilMin);
  const departureFromLabel = formatOfficeMinute(DEPARTURE_FROM_MIN);
  const departureUntilLabel = formatOfficeMinute(DEPARTURE_UNTIL_MIN);
  const inOfficeMs = L.inAt != null;
  const done = !!t.checkOutAt;

  const geofence: OfficeGeofence = t.geofence || FALLBACK_GEOFENCE;
  const geoEval: GeofenceEvaluation | null = geo.status === 'ready' && geo.loc ? evaluatePunchLocation(geo.loc, geofence) : null;
  const geoReady = !!geoEval?.allowed;
  const geoBlockedReason = geoEval && !geoEval.allowed
    ? geoEval.message
    : geo.status === 'locating' ? 'Checking your location…' : (geo.message || 'Location is required to punch in or out.');

  async function act(action: Action) {
    setBusy(action); setErr(''); setMsg('');
    try {
      let location: PunchLocation | null = null;
      if (action === 'IN' || action === 'OUT') {
        // Always take a fresh reading at the moment of the punch; the server checks it too.
        const fresh = await readLocation(0);
        if (!fresh.loc) {
          setErr(fresh.error?.message || 'Location access is required to punch in or out. Allow location for this site and try again.');
          return;
        }
        location = fresh.loc;
        const check = evaluatePunchLocation(location, geofence);
        if (!check.allowed) { setErr(check.message); return; }
      }
      const res = await fetch('/api/hrms/attendance/self', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(location ? { action, location } : { action }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error || 'Could not save attendance'); return; }
      setMsg(d.message || '');
      setData((p: any) => (p ? { ...p, today: d.today } : p));
      setNowMs(Date.now());
    } catch (e: any) { setErr(e.message || 'Network error'); }
    finally { setBusy(null); }
  }

  let badge: { text: string; cls: string };
  if (done) {
    if (t.status === 'PRESENT') badge = { text: 'Full day', cls: 'bg-green-100 text-green-800 border-green-200' };
    else if (t.status === 'LATE') badge = { text: 'Late', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
    else if (t.status === 'HALF_DAY') badge = { text: 'Short day', cls: 'bg-amber-100 text-amber-800 border-amber-200' };
    else badge = { text: String(t.status || 'Checked out'), cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  } else if (inOfficeMs) {
    badge = { text: 'Present — working', cls: 'bg-green-100 text-green-800 border-green-200' };
  } else if (t.status === 'LEAVE') {
    badge = { text: 'Marked leave', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  } else if (t.status) {
    badge = { text: `HR marked: ${String(t.status).replace('_', ' ').toLowerCase()}`, cls: 'bg-amber-50 text-amber-800 border-amber-200' };
  } else {
    badge = { text: 'Not marked yet', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }

  const canLunch = t.canCheckOut && !t.active && L.lunchUsed < LUNCH_ALLOWANCE_MIN;
  const canBreak = t.canCheckOut && !t.active && L.breakUsed < BREAK_ALLOWANCE_MIN;
  const lateNow = officeMinutesOfDay(new Date(nowMs)) > arrivalUntilMin;

  const geoState: 'ok' | 'pending' | 'bad' = geo.status === 'ready' && geoEval
    ? (geoEval.allowed ? 'ok' : 'bad')
    : geo.status === 'locating' ? 'pending' : 'bad';
  const geoTitle =
    geo.status === 'locating' ? 'Checking your location…'
      : geo.status === 'ready' && geoEval
        ? (geoEval.allowed
          ? `At ${geofence.label} · ${metresAway(geoEval.distanceM)} away`
          : geoEval.code === 'LOW_ACCURACY' ? `Still pinpointing your location${geoEval.accuracyM != null ? ` (±${Math.round(geoEval.accuracyM)} m)` : ''}` : `Outside the ${geofence.radiusM} m zone · ${metresAway(geoEval.distanceM)} from office`)
        : geo.status === 'denied' ? 'Location is blocked'
          : geo.status === 'unsupported' ? 'Location not supported'
            : geo.status === 'unavailable' ? 'Location is off'
              : 'Location check failed';
  const geoSub =
    geo.status === 'locating' ? `Punch in and punch out unlock within ${geofence.radiusM} m of ${geofence.label}.`
      : geo.status === 'ready' && geoEval
        ? (geoEval.allowed
          ? (geoEval.distanceM != null && geoEval.distanceM > geofence.radiusM
            ? `Within the ${geofence.radiusM} m office zone plus GPS accuracy allowance${geoEval.accuracyM != null ? ` (±${Math.round(geoEval.accuracyM)} m)` : ''}. Punch in and punch out are enabled.`
            : `Inside the ${geofence.radiusM} m office zone${geoEval.accuracyM != null ? ` (GPS accuracy ±${Math.round(geoEval.accuracyM)} m)` : ''}. Punch in and punch out are enabled.`)
          : geoEval.message + (geoEval.code === 'LOW_ACCURACY' ? ' Retrying automatically…' : ''))
        : (geo.message || geoBlockedReason);

  const locationPanel = (
    <div className={`ps-geo ps-geo-${geoState}`} role="status" aria-live="polite">
      <span className="ps-geo-dot" aria-hidden="true" />
      <div className="ps-geo-text">
        <div className="ps-geo-title">{geoTitle}</div>
        <div className="ps-geo-sub">{geoSub}</div>
      </div>
      <button type="button" className="ps-geo-refresh" onClick={() => { readLocation(0); }} disabled={geo.status === 'locating'}>
        {geo.status === 'locating' ? 'Locating…' : 'Refresh'}
      </button>
    </div>
  );

  const btn = 'btn-primary disabled:opacity-50';
  const actions = (
    <div className="flex flex-wrap items-center gap-2 ps-punch-actions">
      {t.canCheckIn && !inOfficeMs && (
        <button className={btn} disabled={!!busy || !geoReady} title={geoReady ? undefined : geoBlockedReason} onClick={() => act('IN')}>{busy === 'IN' ? 'Saving…' : 'Punch in (Mark present)'}</button>
      )}
      {t.active === 'LUNCH' && (
        <button className={btn} disabled={!!busy} onClick={() => act('LUNCH_END')}>{busy === 'LUNCH_END' ? 'Saving…' : 'Lunch punch out'}</button>
      )}
      {t.active === 'BREAK' && (
        <button className={btn} disabled={!!busy} onClick={() => act('BREAK_END')}>{busy === 'BREAK_END' ? 'Saving…' : 'Break punch out'}</button>
      )}
      {t.canCheckOut && !t.active && (
        <>
          <button className="btn-secondary disabled:opacity-50" disabled={!!busy || !canLunch} onClick={() => act('LUNCH_START')} title={canLunch ? 'Start your lunch (40 min a day)' : 'Lunch allowance used up'}>{busy === 'LUNCH_START' ? 'Saving…' : 'Lunch punch in'}</button>
          <button className="btn-secondary disabled:opacity-50" disabled={!!busy || !canBreak} onClick={() => act('BREAK_START')} title={canBreak ? 'Start your break (20 min a day)' : 'Break allowance used up'}>{busy === 'BREAK_START' ? 'Saving…' : 'Break punch in'}</button>
          <button className="btn-primary disabled:opacity-50" disabled={!!busy || !geoReady} title={geoReady ? undefined : geoBlockedReason} onClick={() => act('OUT')}>{busy === 'OUT' ? 'Saving…' : 'Punch out'}</button>
        </>
      )}
    </div>
  );

  const notices = (
    <>
      {err && <div className="text-sm text-red-700 bg-red-50 border border-red-100 rounded p-2">{err}</div>}
      {msg && <div className="text-sm text-green-800 bg-green-50 border border-green-100 rounded p-2">{msg}</div>}
    </>
  );

  const policyLine = isDefaultShift
    ? `Office 9:00 AM – 5:30 PM (Mon–Sat) · arrive 9:00–9:45 AM · leave 5:00–5:45 PM · ${formatMinutes(requiredSpanMin)} in office incl. 40m lunch + 20m break = ${formatMinutes(requiredNetMin)} net work`
    : `Your shift starts ${shiftLabel} (Mon–Sat) · arrive ${arrivalFromLabel}–${arrivalUntilLabel} · leave ${departureFromLabel}–${departureUntilLabel} · ${formatMinutes(requiredSpanMin)} in office incl. 40m lunch + 20m break = ${formatMinutes(requiredNetMin)} net work`;

  // ---------- Compact strip (Workspace dashboard) ----------
  if (compact) {
    return (
      <div className="card p-4 space-y-3" aria-label="Today's attendance">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-semibold">Today&apos;s attendance</h2>
            <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.text}</span>
            <span className="text-xs text-slate-500">{t.date}</span>
          </div>
          {actions}
        </div>
        {locationPanel}
        {notices}
        {inOfficeMs && (
          <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
            <span>In: <b className="text-[#1d1d1a]">{formatOfficeTime(t.checkInAt)}</b></span>
            <span>Out: <b className="text-[#1d1d1a]">{t.checkOutAt ? formatOfficeTime(t.checkOutAt) : '—'}</b></span>
            <span>In office: <b className="text-[#1d1d1a]">{formatMinutes(L.span)}</b></span>
            <span>Net work: <b className="text-[#1d1d1a]">{formatMinutes(L.net)}</b></span>
            <span className={L.lunchUsed > LUNCH_ALLOWANCE_MIN ? 'text-red-700' : ''}>Lunch: {L.lunchUsed}/{LUNCH_ALLOWANCE_MIN}m</span>
            <span className={L.breakUsed > BREAK_ALLOWANCE_MIN ? 'text-red-700' : ''}>Break: {L.breakUsed}/{BREAK_ALLOWANCE_MIN}m</span>
          </div>
        )}
        {!inOfficeMs && t.status !== 'LEAVE' && (
          <div className="text-xs text-slate-500">Log in, press <b>Mark present</b>, then mark lunch and break (start + end) and check out when you leave.{lateNow ? ` It is past ${arrivalUntilLabel} — marking now will be recorded as late.` : ''}</div>
        )}
        {done && <div className="text-xs text-slate-600">{t.evaluation?.result}</div>}
      </div>
    );
  }

  // ---------- Full card (My Workspace) ----------
  const arrivedState = L.inAt == null ? 'pending' : (officeMinutesOfDay(new Date(L.inAt)) <= arrivalUntilMin ? 'ok' : 'fail');
  const leftState = L.outAt == null ? 'pending' : (officeMinutesOfDay(new Date(L.outAt)) >= DEPARTURE_FROM_MIN ? 'ok' : 'fail');
  const spanState = L.inAt == null ? 'pending' : (L.span >= requiredSpanMin ? 'ok' : (done ? 'fail' : 'pending'));
  const netState = L.inAt == null ? 'pending' : (L.net >= requiredNetMin ? 'ok' : (done ? 'fail' : 'pending'));
  const lunchState = L.lunchUsed > LUNCH_ALLOWANCE_MIN ? 'fail' : (t.lunch?.open || L.lunchUsed === 0 ? 'pending' : 'ok');
  const breakState = L.breakUsed > BREAK_ALLOWANCE_MIN ? 'fail' : (t.break?.open || L.breakUsed === 0 ? 'pending' : 'ok');

  const checks: { state: 'ok' | 'fail' | 'pending'; label: string; detail: string }[] = [
    { state: arrivedState, label: `Arrived between ${arrivalFromLabel} and ${arrivalUntilLabel}`, detail: L.inAt != null ? formatOfficeTime(t.checkInAt) : 'not yet' },
    { state: leftState, label: `Left between ${departureFromLabel} and ${departureUntilLabel}`, detail: L.outAt != null ? formatOfficeTime(t.checkOutAt) : 'not yet' },
    { state: spanState, label: `${formatMinutes(requiredSpanMin)} in office, including lunch and break`, detail: `${formatMinutes(L.span)} so far${L.span < requiredSpanMin ? ` · ${formatMinutes(requiredSpanMin - L.span)} to go` : ''}` },
    { state: netState, label: `${formatMinutes(requiredNetMin)} working time, excluding lunch and break`, detail: `${formatMinutes(L.net)} so far${L.net < requiredNetMin ? ` · ${formatMinutes(requiredNetMin - L.net)} to go` : ''}` },
    { state: lunchState, label: 'Lunch: 40 min a day, marked twice (start and end)', detail: `${L.lunchUsed}m used · ${L.lunchMarks} of 2 marks${L.lunchUsed > LUNCH_ALLOWANCE_MIN ? ` · ${L.lunchUsed - LUNCH_ALLOWANCE_MIN}m over` : ''}` },
    { state: breakState, label: 'Break: 20 min a day, marked twice (start and end)', detail: `${L.breakUsed}m used · ${L.breakMarks} of 2 marks${L.breakUsed > BREAK_ALLOWANCE_MIN ? ` · ${L.breakUsed - BREAK_ALLOWANCE_MIN}m over` : ''}` },
  ];

  const sessions = [...(t.lunch?.sessions || []).map((s: any) => ({ ...s, kind: 'Lunch' })), ...(t.break?.sessions || []).map((s: any) => ({ ...s, kind: 'Break' }))]
    .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());

  const checkInExtra = L.inAt == null ? undefined : [
    arrivedState === 'fail' ? 'late' : null,
    t.checkInDistanceM != null ? `${metresAway(t.checkInDistanceM)} from office` : null,
  ].filter(Boolean).join(' · ') || undefined;
  const checkOutExtra = done ? ([
    String(t.status || '').replace('_', ' ').toLowerCase(),
    t.checkOutDistanceM != null ? `${metresAway(t.checkOutDistanceM)} from office` : null,
  ].filter(Boolean).join(' · ') || undefined) : undefined;

  const stat = (label: string, value: string, extra?: string, warn = false) => (
    <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] p-3">
      <div className="text-[11px] uppercase tracking-[0.12em] text-slate-500">{label}</div>
      <div className={`text-xl font-bold mt-1 ${warn ? 'text-red-700' : 'text-[#171714]'}`}>{value}</div>
      {extra && <div className="text-xs text-slate-500 mt-0.5">{extra}</div>}
    </div>
  );

  return (
    <div className="card p-5 space-y-4" aria-label="Today's attendance">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-semibold">Today&apos;s attendance</h2>
            <span className={`text-[11px] px-2 py-0.5 rounded-full border ${badge.cls}`}>{badge.text}</span>
            <span className="text-xs text-slate-500">{t.date}</span>
          </div>
          <p className="text-xs text-slate-500 mt-1">{policyLine}</p>
        </div>
        {actions}
      </div>

      {locationPanel}
      {notices}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {stat('Check-in', L.inAt != null ? formatOfficeTime(t.checkInAt) : '—', checkInExtra)}
        {stat('Check-out', L.outAt != null ? formatOfficeTime(t.checkOutAt) : '—', checkOutExtra)}
        {stat('In office', inOfficeMs ? formatMinutes(L.span) : '—', `need ${formatMinutes(requiredSpanMin)}`)}
        {stat('Net work', inOfficeMs ? formatMinutes(L.net) : '—', `need ${formatMinutes(requiredNetMin)}`)}
        {stat('Lunch used', `${L.lunchUsed} / ${LUNCH_ALLOWANCE_MIN} min`, `${L.lunchMarks} of 2 marks`, L.lunchUsed > LUNCH_ALLOWANCE_MIN)}
        {stat('Break used', `${L.breakUsed} / ${BREAK_ALLOWANCE_MIN} min`, `${L.breakMarks} of 2 marks`, L.breakUsed > BREAK_ALLOWANCE_MIN)}
      </div>

      {!inOfficeMs && t.status !== 'LEAVE' && (
        <div className="text-sm text-slate-600">
          Press <b>Mark present</b> when you reach the office.{lateNow ? ` It is past ${arrivalUntilLabel}, so marking now will be recorded as late.` : ''}
        </div>
      )}
      {t.active === 'LUNCH' && <div className="text-sm text-amber-800">Lunch is running — press <b>End lunch</b> when you are back at your desk.</div>}
      {t.active === 'BREAK' && <div className="text-sm text-amber-800">Break is running — press <b>End break</b> when you are back.</div>}

      {data.month && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 mb-2">{data.month.label} at a glance</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-sm">
            <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] px-3 py-2"><div className="text-[11px] text-slate-500">Full days</div><div className="font-semibold">{data.month.daysPresent}</div></div>
            <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] px-3 py-2"><div className="text-[11px] text-slate-500">Late</div><div className="font-semibold">{data.month.daysLate}</div></div>
            <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] px-3 py-2"><div className="text-[11px] text-slate-500">Short days</div><div className="font-semibold">{data.month.daysShort}</div></div>
            <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] px-3 py-2"><div className="text-[11px] text-slate-500">Leave / absent</div><div className="font-semibold">{data.month.daysLeave + data.month.daysAbsent}</div></div>
            <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] px-3 py-2"><div className="text-[11px] text-slate-500">Net work</div><div className="font-semibold">{formatMinutes(data.month.workedMinutes)}</div></div>
            <div className="rounded-lg border border-[#eceee6] bg-[#fbfaf6] px-3 py-2"><div className="text-[11px] text-slate-500">Avg / day worked</div><div className="font-semibold">{formatMinutes(data.month.avgMinutes)}</div></div>
          </div>
        </div>
      )}

      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 mb-2">Full-day checklist</div>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
          {checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2 text-sm">
              <Check state={c.state} />
              <span>
                <span className={c.state === 'fail' ? 'text-red-700' : 'text-[#1d1d1a]'}>{c.label}</span>
                <span className="text-xs text-slate-500"> — {c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      {sessions.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500 mb-2">Today&apos;s lunch / break marks</div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Type</th><th>Started</th><th>Ended</th><th>Duration</th></tr></thead><tbody>
            {sessions.map((s: any) => (
              <tr key={s.id}>
                <td>{s.kind}</td>
                <td>{formatOfficeTime(s.startedAt)}</td>
                <td>{s.endedAt ? formatOfficeTime(s.endedAt) : <span className="text-amber-700 font-medium">running…</span>}</td>
                <td>{formatMinutes(s.endedAt ? (new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()) / 60000 : (nowMs - new Date(s.startedAt).getTime()) / 60000)}</td>
              </tr>
            ))}
          </tbody></table></div>
        </div>
      )}

      {done && <div className="text-sm text-slate-600">{t.evaluation?.result}</div>}
    </div>
  );
}
