// Dreamz Power office attendance policy (all clock times are India Standard Time, UTC+5:30).
// Office 9:00 AM - 5:30 PM, Mon-Sat. Arrive any time 9:00-9:45 AM, leave any time 5:00-5:45 PM.
// A full day is 8 hours in the office INCLUDING 40 minutes of lunch and 20 minutes of break,
// which leaves 7 hours of actual work. Lunch is marked twice (start + end), break is too.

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
export const DEPARTURE_FROM_MIN = toMin(ATTENDANCE_POLICY.departureFrom);
export const DEPARTURE_UNTIL_MIN = toMin(ATTENDANCE_POLICY.departureUntil);
export const REQUIRED_SPAN_MIN = ATTENDANCE_POLICY.spanMinutes;
export const REQUIRED_NET_MIN = ATTENDANCE_POLICY.netWorkMinutes;
export const LUNCH_ALLOWANCE_MIN = ATTENDANCE_POLICY.lunchAllowanceMinutes;
export const BREAK_ALLOWANCE_MIN = ATTENDANCE_POLICY.breakAllowanceMinutes;

export function policyBlurb() {
  return 'Office 9:00 AM – 5:30 PM, Mon–Sat. Arrive between 9:00 and 9:45 AM and leave between 5:00 and 5:45 PM. A full day is 8 hours in office including 40 minutes of lunch and 20 minutes of break, which is 7 working hours. Mark yourself present on arrival, mark lunch start and end, mark break start and end, and mark check-out when you leave.';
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

/** '9:05 AM' in IST. */
export function formatOfficeTime(d: Date | string): string {
  const t = typeof d === 'string' ? new Date(d) : d;
  const mins = officeMinutesOfDay(t);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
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
  spanShortBy: number; // minutes short of 8h in office
  netShortBy: number; // minutes short of 7h of work
  arrivalMinute: number | null; // minutes since IST midnight
  departureMinute: number | null;
  arrivedOnTime: boolean; // arrived by 9:45 AM
  arrivedLateBy: number; // minutes after 9:45 AM
  leftInWindow: boolean; // left at or after 5:00 PM
  leftEarlyBy: number; // minutes before 5:00 PM
  lunchWithinAllowance: boolean;
  breakWithinAllowance: boolean;
  complete: boolean; // 8h span and 7h net work
  status: 'PRESENT' | 'LATE' | 'HALF_DAY' | null; // null while not checked in or still working
  result: string; // one-line human summary of the day so far
};

const EMPTY_EVAL = (): DayEvaluation => ({
  punchedIn: false, punchedOut: false, inAt: null, outAt: null,
  spanMinutes: 0, lunchMinutes: 0, breakMinutes: 0, netMinutes: 0,
  spanShortBy: REQUIRED_SPAN_MIN, netShortBy: REQUIRED_NET_MIN,
  arrivalMinute: null, departureMinute: null,
  arrivedOnTime: true, arrivedLateBy: 0, leftInWindow: true, leftEarlyBy: 0,
  lunchWithinAllowance: true, breakWithinAllowance: true,
  complete: false, status: null, result: 'Not marked yet today.',
});

export type EvaluateInput = {
  checkInAt?: Date | string | null;
  checkOutAt?: Date | string | null;
  lunchMinutes?: number | null;
  breakMinutes?: number | null;
};

/**
 * Pure evaluation of one attendance day against the office policy.
 * Pass the lunch/break totals including any session still open (elapsed up to `now`).
 */
export function evaluateDay(input: EvaluateInput, now: Date = new Date()): DayEvaluation {
  const inAt = input.checkInAt ? new Date(input.checkInAt) : null;
  if (!inAt || Number.isNaN(inAt.getTime())) return EMPTY_EVAL();
  const outAt = input.checkOutAt ? new Date(input.checkOutAt) : null;
  const endMs = outAt ? outAt.getTime() : now.getTime();
  const spanMinutes = Math.max(0, Math.round((endMs - inAt.getTime()) / 60000));
  const lunchMinutes = Math.max(0, Math.round(Number(input.lunchMinutes) || 0));
  const breakMinutes = Math.max(0, Math.round(Number(input.breakMinutes) || 0));
  // While a lunch/break is still open its elapsed minutes are already in the totals; never exceed the span.
  const away = Math.min(spanMinutes, lunchMinutes + breakMinutes);
  const netMinutes = Math.max(0, spanMinutes - away);

  const arrivalMinute = officeMinutesOfDay(inAt);
  const arrivedLateBy = Math.max(0, arrivalMinute - ARRIVAL_UNTIL_MIN);
  const departureMinute = outAt ? officeMinutesOfDay(outAt) : null;
  const leftEarlyBy = outAt && departureMinute !== null ? Math.max(0, DEPARTURE_FROM_MIN - departureMinute) : 0;

  const spanShortBy = Math.max(0, REQUIRED_SPAN_MIN - spanMinutes);
  const netShortBy = Math.max(0, REQUIRED_NET_MIN - netMinutes);
  const complete = spanShortBy === 0 && netShortBy === 0;
  const lunchWithinAllowance = lunchMinutes <= LUNCH_ALLOWANCE_MIN;
  const breakWithinAllowance = breakMinutes <= BREAK_ALLOWANCE_MIN;

  let status: DayEvaluation['status'] = null;
  if (outAt) status = arrivedLateBy > 0 ? 'LATE' : complete ? 'PRESENT' : 'HALF_DAY';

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
    const short = [spanShortBy ? `in office ${formatMinutes(spanShortBy)} short of 8h` : '', netShortBy ? `net work ${formatMinutes(netShortBy)} short of 7h` : ''].filter(Boolean).join(', ');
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
  };
}
