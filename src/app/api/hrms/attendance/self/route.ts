import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import {
  ATTENDANCE_POLICY, policyBlurb, officeDateKey, officeDayStartUtc, officeDayEndUtc, officeDayRecordDate,
  evaluateDay, formatOfficeTime, formatMinutes, formatOfficeMinute, formatShiftStart, officeMinutesOfDay,
  shiftRules, LUNCH_ALLOWANCE_MIN, BREAK_ALLOWANCE_MIN,
} from '@/lib/attendance-policy';
import {
  evaluatePunchLocation, normalisePunchLocation, officeGeofence,
  type GeofenceEvaluation, type PunchLocation,
} from '@/lib/attendance-geo';

// Self attendance: an employee marks themselves present on arrival, marks lunch start/end,
// marks break start/end, and marks check-out when leaving. Always the signed-in user's own
// linked employee record - the request body never names an employee.
// Punch in / punch out also require the device location to be inside the office geofence
// (see src/lib/attendance-geo.ts); lunch and break marks are not geofenced.

const locationSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  accuracy: z.number().nonnegative().optional().nullable(),
});
const actionSchema = z.object({
  action: z.enum(['IN', 'OUT', 'LUNCH_START', 'LUNCH_END', 'BREAK_START', 'BREAK_END']),
  location: locationSchema.optional().nullable(),
});

async function linkedEmployee(userId: string) {
  return prisma.employee.findFirst({
    where: { userId, deletedAt: null },
    select: { id: true, firstName: true, lastName: true, department: true, designation: true, shiftStart: true },
  });
}

/** Minutes a lunch/break session counts towards the day (clamped to today's IST window and to `now`). */
function sessionMinutes(startedAt: Date, endedAt: Date | null, now: Date, dayStart: Date, dayEnd: Date) {
  const from = startedAt < dayStart ? dayStart : startedAt;
  const rawEnd = endedAt ? new Date(Math.min(endedAt.getTime(), now.getTime())) : now;
  const end = rawEnd > dayEnd ? dayEnd : rawEnd;
  return Math.max(0, Math.round((end.getTime() - from.getTime()) / 60000));
}

type DayRecord = {
  id: string; status: string; remarks: string | null; checkInAt: Date | null; checkOutAt: Date | null; source: string | null;
  checkInLat: number | null; checkInLng: number | null; checkInAccuracyM: number | null; checkInDistanceM: number | null;
  checkOutLat: number | null; checkOutLng: number | null; checkOutAccuracyM: number | null; checkOutDistanceM: number | null;
};
const dayRecordSelect = {
  id: true, status: true, remarks: true, checkInAt: true, checkOutAt: true, source: true,
  checkInLat: true, checkInLng: true, checkInAccuracyM: true, checkInDistanceM: true,
  checkOutLat: true, checkOutLng: true, checkOutAccuracyM: true, checkOutDistanceM: true,
} as const;

/** Everything about the employee's attendance day: lunch/break buckets from BreakRecord + policy evaluation. */
async function computeDay(employeeId: string, record: Pick<DayRecord, 'checkInAt' | 'checkOutAt'> | null, now: Date, dateKey: string, shiftStart?: string | null) {
  const dayStart = officeDayStartUtc(dateKey);
  const dayEnd = officeDayEndUtc(dateKey);
  const rows: any[] = await (prisma as any).breakRecord.findMany({
    where: { employeeId, startedAt: { gte: dayStart, lt: dayEnd } },
    orderBy: { startedAt: 'asc' },
  });
  const bucket = (isLunch: boolean, allowance: number) => {
    const mine = rows.filter((b) => (isLunch ? b.type === 'LUNCH' : b.type !== 'LUNCH'));
    const sessions = mine.map((b) => {
      const open = !b.endedAt;
      return {
        id: b.id as string,
        startedAt: new Date(b.startedAt).toISOString(),
        endedAt: b.endedAt ? new Date(b.endedAt).toISOString() : null,
        minutes: sessionMinutes(new Date(b.startedAt), b.endedAt ? new Date(b.endedAt) : null, now, dayStart, dayEnd),
        open,
      };
    });
    const used = sessions.reduce((s, x) => s + x.minutes, 0);
    return {
      allowance,
      used,
      remaining: Math.max(0, allowance - used),
      over: Math.max(0, used - allowance),
      // marks = one for each start, one more for each end (2 marks for a completed lunch/break)
      marks: sessions.reduce((n, s) => n + (s.endedAt ? 2 : 1), 0),
      sessions,
      open: sessions.find((s) => s.open) || null,
    };
  };
  const lunch = bucket(true, LUNCH_ALLOWANCE_MIN);
  const brk = bucket(false, BREAK_ALLOWANCE_MIN);
  const evaluation = evaluateDay(
    { checkInAt: record?.checkInAt || null, checkOutAt: record?.checkOutAt || null, lunchMinutes: lunch.used, breakMinutes: brk.used },
    now,
    { shiftStart: shiftStart || null },
  );
  const active = lunch.open ? 'LUNCH' : brk.open ? 'BREAK' : null;
  return { date: dateKey, lunch, break: brk, evaluation, active };
}

async function buildState(employeeId: string, now: Date = new Date(), shiftStart?: string | null) {
  const dateKey = officeDateKey(now);
  const record: DayRecord | null = await prisma.attendanceRecord.findFirst({
    where: { employeeId, date: officeDayRecordDate(dateKey) },
    orderBy: { createdAt: 'desc' },
    select: dayRecordSelect,
  });
  const day = await computeDay(employeeId, record, now, dateKey, shiftStart);
  // The employee's own timing rules (a custom shift start, or the standard 9:00 AM day).
  const rules = shiftRules(shiftStart);
  return {
    date: dateKey,
    serverNow: now.toISOString(),
    recordId: record?.id || null,
    status: record?.status || null,
    remarks: record?.remarks || null,
    markedBySelf: record?.source === 'SELF' || !!record?.checkInAt,
    checkInAt: record?.checkInAt ? new Date(record.checkInAt).toISOString() : null,
    checkOutAt: record?.checkOutAt ? new Date(record.checkOutAt).toISOString() : null,
    // Where the employee was when they punched (null for older rows and HR-marked rows).
    checkInDistanceM: record?.checkInDistanceM ?? null,
    checkInAccuracyM: record?.checkInAccuracyM ?? null,
    checkOutDistanceM: record?.checkOutDistanceM ?? null,
    checkOutAccuracyM: record?.checkOutAccuracyM ?? null,
    geofence: officeGeofence(),
    active: day.active,
    lunch: day.lunch,
    break: day.break,
    evaluation: day.evaluation,
    canCheckIn: !record?.checkInAt && record?.status !== 'LEAVE',
    canCheckOut: !!record?.checkInAt && !record?.checkOutAt,
    // Rules used for this employee: shift start, arrival cut-off, and full-day span / net work.
    rules: {
      ...rules,
      arrivalFrom: formatShiftStart(rules.arrivalFromMin),
      arrivalUntil: formatShiftStart(rules.arrivalUntilMin),
      departureFrom: formatShiftStart(rules.departureFromMin),
      departureUntil: formatShiftStart(rules.departureUntilMin),
    },
    policy: {
      ...ATTENDANCE_POLICY,
      arrivalFrom: formatShiftStart(rules.arrivalFromMin),
      arrivalUntil: formatShiftStart(rules.arrivalUntilMin),
      spanMinutes: rules.requiredSpanMin,
      netWorkMinutes: rules.requiredNetMin,
      shiftStart: rules.shiftStart,
      shiftStartMin: rules.shiftStartMin,
      arrivalFromMin: rules.arrivalFromMin,
      arrivalUntilMin: rules.arrivalUntilMin,
      requiredSpanMin: rules.requiredSpanMin,
      requiredNetMin: rules.requiredNetMin,
      blurb: policyBlurb(shiftStart),
    },
  };
}

/** Month-to-date summary for the employee: day counts by status + net working time. */
async function buildMonthSummary(employeeId: string, now: Date = new Date()) {
  const dateKey = officeDateKey(now);
  const [y, m] = dateKey.split('-').map(Number);
  const from = officeDayRecordDate(`${y}-${String(m).padStart(2, '0')}-01`);
  const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const to = officeDayRecordDate(nextMonth);
  const rows = await prisma.attendanceRecord.findMany({
    where: { employeeId, date: { gte: from, lt: to } },
    select: { date: true, status: true, workedMinutes: true, lunchMinutes: true, breakMinutes: true, checkInAt: true },
    orderBy: { date: 'asc' },
  });
  // one entry per calendar day (latest row wins) so re-marks do not double count
  const byDay = new Map<string, typeof rows[number]>();
  for (const r of rows) byDay.set(r.date.toISOString().slice(0, 10), r);
  const counts: Record<string, number> = { PRESENT: 0, LATE: 0, HALF_DAY: 0, ABSENT: 0, LEAVE: 0 };
  let workedMinutes = 0, daysMarked = 0, daysSelf = 0, late = 0;
  for (const r of byDay.values()) {
    daysMarked += 1;
    counts[r.status] = (counts[r.status] || 0) + 1;
    if (r.checkInAt) { daysSelf += 1; workedMinutes += r.workedMinutes || 0; }
    if (r.status === 'LATE') late += 1;
  }
  const monthName = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return {
    month: dateKey.slice(0, 7),
    label: monthName,
    daysMarked,
    daysPresent: counts.PRESENT || 0,
    daysLate: counts.LATE || 0,
    daysShort: counts.HALF_DAY || 0,
    daysAbsent: counts.ABSENT || 0,
    daysLeave: counts.LEAVE || 0,
    daysSelf,
    workedMinutes,
    avgMinutes: daysSelf ? Math.round(workedMinutes / daysSelf) : 0,
  };
}

export async function GET() {
  try {
    const user = await requireUser();
    const emp = await linkedEmployee(user.id);
    if (!emp) {
      return ok({ linked: false, message: 'No employee profile is linked to this account. Ask HR/Admin to link your user to an employee record.' });
    }
    const now = new Date();
    const today = await buildState(emp.id, now, emp.shiftStart);
    const month = await buildMonthSummary(emp.id, now);
    return ok({
      linked: true,
      employee: { id: emp.id, name: `${emp.firstName} ${emp.lastName || ''}`.trim(), department: emp.department || null, designation: emp.designation || null, shiftStart: emp.shiftStart || null },
      today,
      month,
    });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `att-self:${user.id}`), limit: 40, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json().catch(() => ({}));
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const action = parsed.data.action;

    const emp = await linkedEmployee(user.id);
    if (!emp) return bad('No employee profile is linked to this account. Ask HR/Admin to link your employee record.', 400);

    const now = new Date();
    const dateKey = officeDateKey(now);
    const dayStart = officeDayStartUtc(dateKey);
    const recordDate = officeDayRecordDate(dateKey);

    let record: DayRecord | null = await prisma.attendanceRecord.findFirst({
      where: { employeeId: emp.id, date: recordDate },
      orderBy: { createdAt: 'desc' },
      select: dayRecordSelect,
    });

    // Punch in / punch out are allowed only from inside the office geofence. The browser sends
    // the device reading; this server-side check is what actually enforces it.
    let punch: { loc: PunchLocation; geo: GeofenceEvaluation } | null = null;
    if (action === 'IN' || action === 'OUT') {
      const rawLocation = parsed.data.location;
      if (!rawLocation) {
        return bad('Location access is required to punch in or out. Allow location for this site in your browser and try again.', 400, { code: 'LOCATION_REQUIRED' });
      }
      const geo = evaluatePunchLocation(rawLocation, officeGeofence());
      const loc = normalisePunchLocation(rawLocation);
      if (!geo.allowed || !loc) {
        const status = geo.code === 'INVALID_LOCATION' ? 400 : geo.code === 'LOW_ACCURACY' ? 422 : 403;
        return bad(geo.message, status, {
          code: geo.code, distanceM: geo.distanceM, radiusM: geo.radiusM, accuracyM: geo.accuracyM, allowedM: geo.allowedM,
        });
      }
      punch = { loc, geo };
    }

    // Close any lunch/break still left open (including ones forgotten on an earlier day).
    const closeOpen = async (type?: 'LUNCH' | 'BREAK') => {
      const where: any = { employeeId: emp.id, endedAt: null };
      if (type === 'LUNCH') where.type = 'LUNCH';
      if (type === 'BREAK') where.type = { not: 'LUNCH' };
      const open: any[] = await (prisma as any).breakRecord.findMany({ where });
      for (const b of open) {
        const started = new Date(b.startedAt);
        await (prisma as any).breakRecord.update({ where: { id: b.id }, data: { endedAt: now < started ? started : now } });
      }
    };

    let message = '';

    if (action === 'IN') {
      if (record?.checkInAt) return bad(`You are already marked present today (check-in ${formatOfficeTime(record.checkInAt)}).`, 409);
      if (record?.status === 'LEAVE') return bad('Today is marked as leave in HRMS. Ask HR if you have come in.', 409);
      await closeOpen(); // stale sessions from earlier days
      // The arrival cut-off follows the employee's own shift start (11:30 shift -> 12:15 cut-off).
      const inRules = shiftRules(emp.shiftStart);
      const cutOffLabel = formatOfficeMinute(inRules.arrivalUntilMin);
      const late = officeMinutesOfDay(now) > inRules.arrivalUntilMin;
      const note = `Self check-in at ${formatOfficeTime(now)}${late ? ` (after ${cutOffLabel})` : ''}`;
      const remarks = record?.remarks && !record.remarks.startsWith('Self check-in') && record.source !== 'SELF' ? `${record.remarks} · ${note}` : note;
      const isNew = !record;
      const g = punch!;
      const geoFields = {
        checkInLat: g.loc.lat, checkInLng: g.loc.lng,
        checkInAccuracyM: g.loc.accuracy, checkInDistanceM: g.geo.distanceM,
      };
      const saved = record
        ? await prisma.attendanceRecord.update({ where: { id: record.id }, data: { checkInAt: now, status: 'PRESENT', source: 'SELF', remarks, ...geoFields } })
        : await prisma.attendanceRecord.create({ data: { employeeId: emp.id, date: recordDate, status: 'PRESENT', checkInAt: now, source: 'SELF', remarks, ...geoFields } });
      await auditLog({
        actorId: user.id, action: isNew ? 'CREATE' : 'UPDATE', entityType: 'EmployeeAttendance', entityId: saved.id,
        summary: `Self attendance: marked present at ${formatOfficeTime(now)}${late ? ' (late)' : ''}`,
        after: {
          employeeId: emp.id, date: dateKey, checkInAt: now.toISOString(), late,
          location: { lat: g.loc.lat, lng: g.loc.lng, accuracyM: g.loc.accuracy, distanceM: g.geo.distanceM, radiusM: g.geo.radiusM, code: g.geo.code },
        },
      });
      message = late
        ? `Marked present at ${formatOfficeTime(now)} — after the ${cutOffLabel} arrival cut-off, so today counts as late.`
        : `Marked present at ${formatOfficeTime(now)}. Have a good day!`;
      record = {
        id: saved.id, status: saved.status, remarks: saved.remarks, checkInAt: saved.checkInAt, checkOutAt: saved.checkOutAt, source: saved.source,
        checkInLat: saved.checkInLat, checkInLng: saved.checkInLng, checkInAccuracyM: saved.checkInAccuracyM, checkInDistanceM: saved.checkInDistanceM,
        checkOutLat: saved.checkOutLat, checkOutLng: saved.checkOutLng, checkOutAccuracyM: saved.checkOutAccuracyM, checkOutDistanceM: saved.checkOutDistanceM,
      };
    } else if (action === 'OUT') {
      if (!record?.checkInAt) return bad('Mark yourself present first.', 400);
      if (record.checkOutAt) return bad(`You already checked out today at ${formatOfficeTime(record.checkOutAt)}.`, 409);
      await closeOpen();
      const day = await computeDay(emp.id, { checkInAt: record.checkInAt, checkOutAt: now }, now, dateKey, emp.shiftStart);
      const ev = day.evaluation;
      const status = ev.status || 'PRESENT';
      const auto = `In ${formatOfficeTime(record.checkInAt)} · Out ${formatOfficeTime(now)} · in office ${formatMinutes(ev.spanMinutes)} · lunch ${day.lunch.used}m · break ${day.break.used}m · net work ${formatMinutes(ev.netMinutes)}`;
      const remarks = record.remarks && !record.remarks.startsWith('Self check-in') && record.source !== 'SELF' ? `${record.remarks} · ${auto}` : auto;
      const g = punch!;
      await prisma.attendanceRecord.update({
        where: { id: record.id },
        data: {
          checkOutAt: now, status, lunchMinutes: day.lunch.used, breakMinutes: day.break.used, workedMinutes: ev.netMinutes, source: 'SELF', remarks,
          checkOutLat: g.loc.lat, checkOutLng: g.loc.lng, checkOutAccuracyM: g.loc.accuracy, checkOutDistanceM: g.geo.distanceM,
        },
      });
      await auditLog({
        actorId: user.id, action: 'UPDATE', entityType: 'EmployeeAttendance', entityId: record.id,
        summary: `Self attendance: checked out at ${formatOfficeTime(now)} (${status}, net ${formatMinutes(ev.netMinutes)})`,
        after: {
          date: dateKey, checkOutAt: now.toISOString(), status, lunchMinutes: day.lunch.used, breakMinutes: day.break.used, workedMinutes: ev.netMinutes,
          location: { lat: g.loc.lat, lng: g.loc.lng, accuracyM: g.loc.accuracy, distanceM: g.geo.distanceM, radiusM: g.geo.radiusM, code: g.geo.code },
        },
      });
      message = status === 'PRESENT'
        ? `Checked out at ${formatOfficeTime(now)} — full day complete (${formatMinutes(ev.spanMinutes)} in office, ${formatMinutes(ev.netMinutes)} net work).`
        : status === 'LATE'
          ? `Checked out at ${formatOfficeTime(now)} — recorded LATE (marked late by ${ev.arrivedLateBy}m${ev.complete ? '' : `, ${formatMinutes(Math.max(ev.spanShortBy, ev.netShortBy))} short of a full day`}).`
          : `Checked out at ${formatOfficeTime(now)} — short of a full day: ${ev.spanShortBy ? `${formatMinutes(ev.spanShortBy)} short of ${formatMinutes(ev.requiredSpanMin)} in office` : ''}${ev.spanShortBy && ev.netShortBy ? ' and ' : ''}${ev.netShortBy ? `${formatMinutes(ev.netShortBy)} short of ${formatMinutes(ev.requiredNetMin)} net work` : ''}.`;
      record = { ...record, checkOutAt: now, status };
    } else {
      // Lunch / break marks: only while checked in and not yet checked out.
      const isLunch = action.startsWith('LUNCH');
      const starting = action.endsWith('_START');
      const label = isLunch ? 'Lunch' : 'Break';
      if (!record?.checkInAt) return bad('Mark yourself present first.', 400);
      if (record.checkOutAt) return bad(`You have already checked out today at ${formatOfficeTime(record.checkOutAt)}.`, 409);

      if (starting) {
        const open = await (prisma as any).breakRecord.findFirst({ where: { employeeId: emp.id, endedAt: null }, orderBy: { startedAt: 'desc' } });
        if (open) {
          return bad(open.type === 'LUNCH' ? 'Your lunch is already running — mark lunch end when you are back first.' : 'A break is already running — mark break end first.', 409);
        }
        const day = await computeDay(emp.id, record, now, dateKey, emp.shiftStart);
        const bucket = isLunch ? day.lunch : day.break;
        if (bucket.remaining <= 0) {
          return bad(`${label} allowance for today is used up (${bucket.used} of ${bucket.allowance} min).${bucket.over ? ` You are ${bucket.over} min over.` : ''}`, 400);
        }
        const row = await (prisma as any).breakRecord.create({ data: { employeeId: emp.id, type: isLunch ? 'LUNCH' : 'BREAK', startedAt: now } });
        await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'BreakRecord', entityId: row.id, summary: `${label} started (self attendance)`, after: { employeeId: emp.id, type: isLunch ? 'LUNCH' : 'BREAK' } });
        message = `${label} started at ${formatOfficeTime(now)} — ${bucket.remaining} min of ${label.toLowerCase()} left today. Mark ${label.toLowerCase()} end when you are back.`;
      } else {
        const open = await (prisma as any).breakRecord.findFirst({
          where: { employeeId: emp.id, endedAt: null, ...(isLunch ? { type: 'LUNCH' } : { type: { not: 'LUNCH' } }) },
          orderBy: { startedAt: 'desc' },
        });
        if (!open) return bad(`No ${label.toLowerCase()} is running.`, 400);
        if (new Date(open.startedAt) < dayStart) {
          // started on an earlier day: close it without counting towards today
          await (prisma as any).breakRecord.update({ where: { id: open.id }, data: { endedAt: now } });
          message = `An old ${label.toLowerCase()} from an earlier day was closed.`;
        } else {
          await (prisma as any).breakRecord.update({ where: { id: open.id }, data: { endedAt: now } });
          const day = await computeDay(emp.id, record, now, dateKey, emp.shiftStart);
          const bucket = isLunch ? day.lunch : day.break;
          await prisma.attendanceRecord.update({
            where: { id: record.id },
            data: { lunchMinutes: day.lunch.used, breakMinutes: day.break.used, workedMinutes: day.evaluation.netMinutes, source: 'SELF' },
          });
          await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'BreakRecord', entityId: open.id, summary: `${label} ended (self attendance)`, after: { employeeId: emp.id, minutes: bucket.sessions[bucket.sessions.length - 1]?.minutes } });
          const usedNow = bucket.sessions[bucket.sessions.length - 1]?.minutes ?? 0;
          message = bucket.over > 0
            ? `${label} ended — this one was ${formatMinutes(usedNow)}; today's ${label.toLowerCase()} total is ${bucket.used}m, ${bucket.over} min over the ${bucket.allowance}-min allowance.`
            : `${label} ended — ${formatMinutes(usedNow)} taken. ${bucket.remaining} min of ${label.toLowerCase()} left today.`;
        }
      }
    }

    const today = await buildState(emp.id, now, emp.shiftStart);
    return ok({ message, today });
  } catch (e) {
    return handleApiError(e);
  }
}
