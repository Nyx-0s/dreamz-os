// Dreamz Power office attendance policy (all clock times are India Standard Time, UTC+5:30).
// Office 9:00 AM - 5:30 PM, Mon-Sat. Arrive any time 9:00-9:45 AM, leave any time 5:00-5:45 PM.
// A full day is 8 hours in the office INCLUDING 40 minutes of lunch and 20 minutes of break,
// which leaves 7 hours of actual work. Lunch is marked twice (start + end), break is too.
//
// Per-employee shift start: an employee can have their own start time (e.g. 11:30 AM) while
// the office closing time stays the same for everyone. Their arrival cut-off moves with them
// (shift start + 45 minutes) and their full-day span shrinks to fit before office close
// (11:30 -> 6h in office, 5h net work), so leaving at the same time as everyone else is a full day.

export const OFFICE_UTC_OFFSET_MINUTES = 330; // IST, no daylight saving

export const ATTENDANCE_POLICY = {
  timezone: 'Asia/Kolkata',
  workingDays: 'Mon–Sat',
  officeStart: '09:00',
  officeEnd: '17:30',
  arrivalFrom: '09:00',
  arrivalUntil: '09:45',
  departureFrom: '17:00',
  departureUntil: '17:45',
  spanMinutes: 480, // 8 hours in office, including lunch + break
  lunchAllowanceMinutes: 40,
  breakAllowanceMinutes: 20,
  netWorkMinutes: 420, // 7 hours of working time
  lunchMarks: 2, // start + end
  breakMarks: 2, // start + end
} as const;

function toMin(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export const OFFICE_START_MIN = toMin(ATTENDANCE_POLICY.officeStart);
export const OFFICE_END_MIN = toMin(ATTENDANCE_POLICY.officeEnd);
export const ARRIVAL_FROM_MIN = toMin(ATTENDANCE_POLICY.arrivalFrom);
export const ARRIVAL_UNTIL_MIN = toMin(ATTENDANCE_POLICY.arrivalUntil);
export const ARRIVAL_GRACE_MIN = ARRIVAL_UNTIL_MIN - ARRIVAL_FROM_MIN; // 45 min after shift start
export const DEPARTURE_FROM_MIN = toMin(ATTENDANCE_POLICY.departureFrom);
export const DEPARTURE_UNTIL_MIN = toMin(ATTENDANCE_POLICY.departureUntil);
export const REQUIRED_SPAN_MIN = ATTENDANCE_POLICY.spanMinutes;
export const REQUIRED_NET_MIN = ATTENDANCE_POLICY.netWorkMinutes;
export const LUNCH_ALLOWANCE_MIN = ATTENDANCE_POLICY.lunchAllowanceMinutes;
export const BREAK_ALLOWANCE_MIN = ATTENDANCE_POLICY.breakAllowanceMinutes;

// A shift start outside this range is treated as invalid and falls back to the office default.
const SHIFT_START_MIN_MIN = 4 * 60; // 04:00
const SHIFT_START_MIN_MAX = 15 * 60; // 15:00

/**
 * Parse an employee's shift start ("HH:MM", 24h IST) into minutes since midnight.
 * Accepts "9:30" or "09:30"; returns null for empty or out-of-range values (meaning: office default 9:00).
 */
export function parseShiftStart(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || min > 59) return null;
  const total = h * 60 + min;
  if (total < SHIFT_START_MIN_MIN || total > SHIFT_START_MIN_MAX) return null;
  return total;
}

/** Canonical "HH:MM" shift start, or null when it is the office default / invalid. */
export function normaliseShiftStart(value: unknown): string | null {
  const mins = parseShiftStart(value);
  if (mins === null) return null;
  return formatShiftStart(mins);
}

/** 690 -> '11:30' (24h, used for storage and <input type="time">). */
export function formatShiftStart(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export type ShiftRules = {
  shiftStart: string; // 'HH:MM' 24h
  shiftStartMin: number;
  arrivalFromMin: number;
  arrivalUntilMin: number;
  departureFromMin: number;
  departureUntilMin: number;
  officeEndMin: number;
  requiredSpanMin: number; // in-office span for a full day
  requiredNetMin: number; // working time for a full day (span minus lunch + break allowance)
  isDefault: boolean; // true when the employee follows the standard 9:00 AM start
};

/** All timing rules for one employee's shift. No shiftStart (or an invalid one) = the standard 9:00 AM policy. */
export function shiftRules(shiftStart?: string | null): ShiftRules {
  const parsed = parseShiftStart(shiftStart);
  const shiftStartMin = parsed === null ? OFFICE_START_MIN : parsed;
  const isDefault = shiftStartMin === OFFICE_START_MIN;
  const requiredSpanMin = Math.min(REQUIRED_SPAN_MIN, Math.max(60, OFFICE_END_MIN - shiftStartMin));
  const requiredNetMin = Math.max(0, requiredSpanMin - LUNCH_ALLOWANCE_MIN - BREAK_ALLOWANCE_MIN);
  return {
    shiftStart: formatShiftStart(shiftStartMin),
    shiftStartMin,
    arrivalFromMin: shiftStartMin,
    arrivalUntilMin: shiftStartMin + ARRIVAL_GRACE_MIN,
    departureFromMin: DEPARTURE_FROM_MIN,
    departureUntilMin: DEPARTURE_UNTIL_MIN,
    officeEndMin: OFFICE_END_MIN,
    requiredSpanMin,
    requiredNetMin,
    isDefault,
  };
}

export function policyBlurb(shiftStart?: string | null) {
  const r = shiftRules(shiftStart);
  if (r.isDefault) {
    return 'Office 9:00 AM – 5:30 PM, Mon–Sat. Arrive between 9:00 and 9:45 AM and leave between 5:00 and 5:45 PM. A full day is 8 hours in office including 40 minutes of lunch and 20 minutes of break, which is 7 working hours. Mark yourself present on arrival, mark lunch start and end, mark break start and end, and mark check-out when you leave.';
  }
  return `Your shift starts at ${formatOfficeMinute(r.shiftStartMin)} and the office closes at ${formatOfficeMinute(OFFICE_END_MIN)}, Mon–Sat. Arrive between ${formatOfficeMinute(r.arrivalFromMin)} and ${formatOfficeMinute(r.arrivalUntilMin)} and leave between ${formatOfficeMinute(r.departureFromMin)} and ${formatOfficeMinute(r.departureUntilMin)}. A full day for your shift is ${formatMinutes(r.requiredSpanMin)} in office including 40 minutes of lunch and 20 minutes of break, which is ${formatMinutes(r.requiredNetMin)} of working time. Mark yourself present on arrival, mark lunch start and end, mark break start and end, and mark check-out when you leave.`;
}

/** Minutes since IST midnight for a moment in time (0-1439). */
export function officeMinutesOfDay(d: Date | string): number {
  const t = typeof d === 'string' ? new Date(d) : d;
  return (Math.floor(t.getTime() / 60000) + OFFICE_UTC_OFFSET_MINUTES + 1440 * 10000) % 1440;
}

/** The IST calendar day of a moment, as YYYY-MM-DD. */
export function officeDateKey(d: Date | string = new Date()): string {
  const t = typeof d === 'string' ? new Date(d) : d;
  return new Date(t.getTime() + OFFICE_UTC_OFFSET_MINUTES * 60000).toISOString().slice(0, 10);
}

/** UTC instant at which an IST day starts. */
export function officeDayStartUtc(dateKey: string): Date {
  return new Date(new Date(`${dateKey}T00:00:00.000Z`).getTime() - OFFICE_UTC_OFFSET_MINUTES * 60000);
}

/** UTC instant at which an IST day ends (exclusive). */
export function officeDayEndUtc(dateKey: string): Date {
  return new Date(officeDayStartUtc(dateKey).getTime() + 24 * 60 * 60 * 1000);
}

/** Value stored in AttendanceRecord.date for an IST calendar day (matches existing rows: UTC midnight of the date). */
export function officeDayRecordDate(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

/** Minutes since IST midnight -> '9:05 AM'. */
export function formatOfficeMinute(minsRaw: number): string {
  const mins = ((Math.round(minsRaw) % 1440) + 1440) % 1440;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/** '9:05 AM' in IST. */
export function formatOfficeTime(d: Date | string): string {
  const t = typeof d === 'string' ? new Date(d) : d;
  return formatOfficeMinute(officeMinutesOfDay(t));
}

/** '7h 05m' / '45m' / '0m'. */
export function formatMinutes(total: number | null | undefined): string {
  const mins = Math.max(0, Math.round(Number(total) || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export type DayEvaluation = {
  punchedIn: boolean;
  punchedOut: boolean;
  inAt: string | null;
  outAt: string | null;
  spanMinutes: number; // in office (check-out minus check-in; until now while still in)
  lunchMinutes: number;
  breakMinutes: number;
  netMinutes: number; // span minus lunch minus break
  spanShortBy: number; // minutes short of the required in-office span
  netShortBy: number; // minutes short of the required working time
  arrivalMinute: number | null; // minutes since IST midnight
  departureMinute: number | null;
  arrivedOnTime: boolean; // arrived by the employee's arrival cut-off
  arrivedLateBy: number; // minutes after the arrival cut-off
  leftInWindow: boolean; // left at or after 5:00 PM
  leftEarlyBy: number; // minutes before 5:00 PM
  lunchWithinAllowance: boolean;
  breakWithinAllowance: boolean;
  complete: boolean; // required span and required net work reached
  status: 'PRESENT' | 'LATE' | 'HALF_DAY' | null; // null while not checked in or still working
  result: string; // one-line human summary of the day so far
  // The rules this day was judged against (employee shift start, or the office default).
  shiftStart: string; // 'HH:MM' 24h
  arrivalUntilMin: number; // arrival cut-off in minutes since IST midnight
  requiredSpanMin: number;
  requiredNetMin: number;
};

function emptyEval(rules: ShiftRules): DayEvaluation {
  return {
    punchedIn: false, punchedOut: false, inAt: null, outAt: null,
    spanMinutes: 0, lunchMinutes: 0, breakMinutes: 0, netMinutes: 0,
    spanShortBy: rules.requiredSpanMin, netShortBy: rules.requiredNetMin,
    arrivalMinute: null, departureMinute: null,
    arrivedOnTime: true, arrivedLateBy: 0, leftInWindow: true, leftEarlyBy: 0,
    lunchWithinAllowance: true, breakWithinAllowance: true,
    complete: false, status: null, result: 'Not marked yet today.',
    shiftStart: rules.shiftStart, arrivalUntilMin: rules.arrivalUntilMin,
    requiredSpanMin: rules.requiredSpanMin, requiredNetMin: rules.requiredNetMin,
  };
}

export type EvaluateInput = {
  checkInAt?: Date | string | null;
  checkOutAt?: Date | string | null;
  lunchMinutes?: number | null;
  breakMinutes?: number | null;
};

export type EvaluateOptions = {
  /** Employee's shift start ("HH:MM", 24h IST). Omit/null for the standard 9:00 AM start. */
  shiftStart?: string | null;
};

/**
 * Pure evaluation of one attendance day against the office policy (and the employee's own
 * shift start, when they have one). Pass the lunch/break totals including any session still
 * open (elapsed up to `now`).
 */
export function evaluateDay(input: EvaluateInput, now: Date = new Date(), opts: EvaluateOptions = {}): DayEvaluation {
  const rules = shiftRules(opts.shiftStart);
  const inAt = input.checkInAt ? new Date(input.checkInAt) : null;
  if (!inAt || Number.isNaN(inAt.getTime())) return emptyEval(rules);
  const outAt = input.checkOutAt ? new Date(input.checkOutAt) : null;
  const endMs = outAt ? outAt.getTime() : now.getTime();
  const spanMinutes = Math.max(0, Math.round((endMs - inAt.getTime()) / 60000));
  const lunchMinutes = Math.max(0, Math.round(Number(input.lunchMinutes) || 0));
  const breakMinutes = Math.max(0, Math.round(Number(input.breakMinutes) || 0));
  // While a lunch/break is still open its elapsed minutes are already in the totals; never exceed the span.
  const away = Math.min(spanMinutes, lunchMinutes + breakMinutes);
  const netMinutes = Math.max(0, spanMinutes - away);

  const arrivalMinute = officeMinutesOfDay(inAt);
  // Arrival cut-off moves with the employee's shift: 9:00 start -> 9:45, 11:30 start -> 12:15.
  const arrivedLateBy = Math.max(0, arrivalMinute - rules.arrivalUntilMin);
  const departureMinute = outAt ? officeMinutesOfDay(outAt) : null;
  const leftEarlyBy = outAt && departureMinute !== null ? Math.max(0, rules.departureFromMin - departureMinute) : 0;

  const spanShortBy = Math.max(0, rules.requiredSpanMin - spanMinutes);
  const netShortBy = Math.max(0, rules.requiredNetMin - netMinutes);
  const complete = spanShortBy === 0 && netShortBy === 0;
  const lunchWithinAllowance = lunchMinutes <= LUNCH_ALLOWANCE_MIN;
  const breakWithinAllowance = breakMinutes <= BREAK_ALLOWANCE_MIN;

  let status: DayEvaluation['status'] = null;
  if (outAt) status = arrivedLateBy > 0 ? 'LATE' : complete ? 'PRESENT' : 'HALF_DAY';

  const spanLabel = formatMinutes(rules.requiredSpanMin);
  const netLabel = formatMinutes(rules.requiredNetMin);
  const parts: string[] = [`In ${formatOfficeTime(inAt)}`];
  if (outAt) parts.push(`Out ${formatOfficeTime(outAt)}`);
  parts.push(`in office ${formatMinutes(spanMinutes)}`);
  parts.push(`lunch ${lunchMinutes}m`, `break ${breakMinutes}m`, `net work ${formatMinutes(netMinutes)}`);
  let tail: string;
  if (!outAt) {
    tail = `still working — ${formatMinutes(netShortBy)} of work to go`;
  } else if (status === 'PRESENT') {
    tail = 'full day';
  } else if (status === 'LATE') {
    tail = `late by ${arrivedLateBy}m${complete ? '' : `, short by ${formatMinutes(Math.max(spanShortBy, netShortBy))}`}`;
  } else {
    const short = [spanShortBy ? `in office ${formatMinutes(spanShortBy)} short of ${spanLabel}` : '', netShortBy ? `net work ${formatMinutes(netShortBy)} short of ${netLabel}` : ''].filter(Boolean).join(', ');
    tail = `short day — ${short}`;
  }
  return {
    punchedIn: true,
    punchedOut: !!outAt,
    inAt: inAt.toISOString(),
    outAt: outAt ? outAt.toISOString() : null,
    spanMinutes, lunchMinutes, breakMinutes, netMinutes,
    spanShortBy, netShortBy,
    arrivalMinute, departureMinute,
    arrivedOnTime: arrivedLateBy === 0, arrivedLateBy,
    leftInWindow: leftEarlyBy === 0, leftEarlyBy,
    lunchWithinAllowance, breakWithinAllowance,
    complete, status,
    result: `${parts.join(' · ')} — ${tail}`,
    shiftStart: rules.shiftStart, arrivalUntilMin: rules.arrivalUntilMin,
    requiredSpanMin: rules.requiredSpanMin, requiredNetMin: rules.requiredNetMin,
  };
}
