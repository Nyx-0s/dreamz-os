import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_POLICY, evaluateDay, formatMinutes, formatOfficeMinute, formatOfficeTime, normaliseShiftStart,
  officeDateKey, officeDayStartUtc, officeMinutesOfDay, parseShiftStart, policyBlurb, shiftRules,
} from './attendance-policy';

// Helper: an IST wall-clock moment on 2026-12-18 (IST = UTC+5:30).
const ist = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 18, h, m) - 330 * 60000);

describe('attendance policy constants', () => {
  it('is 8 hours in office = 7 working hours + 40 min lunch + 20 min break', () => {
    expect(ATTENDANCE_POLICY.spanMinutes).toBe(480);
    expect(ATTENDANCE_POLICY.netWorkMinutes).toBe(420);
    expect(ATTENDANCE_POLICY.lunchAllowanceMinutes).toBe(40);
    expect(ATTENDANCE_POLICY.breakAllowanceMinutes).toBe(20);
    expect(ATTENDANCE_POLICY.lunchAllowanceMinutes + ATTENDANCE_POLICY.breakAllowanceMinutes).toBe(ATTENDANCE_POLICY.spanMinutes - ATTENDANCE_POLICY.netWorkMinutes);
  });

  it('office 9:00-17:30, arrival window 9:00-9:45, departure window 17:00-17:45', () => {
    expect([ATTENDANCE_POLICY.officeStart, ATTENDANCE_POLICY.officeEnd]).toEqual(['09:00', '17:30']);
    expect([ATTENDANCE_POLICY.arrivalFrom, ATTENDANCE_POLICY.arrivalUntil]).toEqual(['09:00', '09:45']);
    expect([ATTENDANCE_POLICY.departureFrom, ATTENDANCE_POLICY.departureUntil]).toEqual(['17:00', '17:45']);
  });
});

describe('IST time helpers', () => {
  it('converts UTC to IST clock time regardless of server timezone', () => {
    expect(formatOfficeTime(ist(9, 5))).toBe('9:05 AM');
    expect(formatOfficeTime(ist(17, 30))).toBe('5:30 PM');
    expect(formatOfficeTime(ist(12, 0))).toBe('12:00 PM');
    expect(officeMinutesOfDay(ist(9, 45))).toBe(585);
    // 03:30 UTC is 9:00 AM IST
    expect(formatOfficeTime(new Date('2026-12-18T03:30:00.000Z'))).toBe('9:00 AM');
  });

  it('derives the IST calendar day (late-evening IST is still the same day, though UTC has rolled over)', () => {
    expect(officeDateKey(ist(23, 30))).toBe('2026-12-18');
    expect(officeDateKey(new Date('2026-12-18T18:45:00.000Z'))).toBe('2026-12-19'); // 00:15 IST next day
    expect(officeDayStartUtc('2026-12-18').toISOString()).toBe('2026-12-17T18:30:00.000Z');
  });

  it('formats durations', () => {
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(420)).toBe('7h 00m');
    expect(formatMinutes(485)).toBe('8h 05m');
  });
});

describe('evaluateDay', () => {
  it('is empty before checking in', () => {
    const e = evaluateDay({}, ist(9, 10));
    expect(e.punchedIn).toBe(false);
    expect(e.status).toBeNull();
    expect(e.complete).toBe(false);
  });

  it('counts a full day: 8h in office with 40m lunch and 20m break leaves 7h of work', () => {
    // 9:15 AM to 5:35 PM = 500 min in office; lunch 40, break 20 -> net 440 (7h 20m)
    const e = evaluateDay({ checkInAt: ist(9, 15), checkOutAt: ist(17, 35), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0));
    expect(e.spanMinutes).toBe(500);
    expect(e.netMinutes).toBe(440);
    expect(e.complete).toBe(true);
    expect(e.status).toBe('PRESENT');
    expect(e.arrivedOnTime).toBe(true);
    expect(e.leftInWindow).toBe(true);
    expect(e.result).toContain('full day');
  });

  it('is exactly complete at 8h span with 40m lunch and 20m break (net 7h)', () => {
    const e = evaluateDay({ checkInAt: ist(9, 0), checkOutAt: ist(17, 0), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0));
    expect(e.spanMinutes).toBe(480);
    expect(e.netMinutes).toBe(420);
    expect(e.complete).toBe(true);
    expect(e.status).toBe('PRESENT');
    expect(e.spanShortBy).toBe(0);
    expect(e.netShortBy).toBe(0);
  });

  it('is a short day when the span is under 8h or the net work is under 7h', () => {
    const early = evaluateDay({ checkInAt: ist(9, 0), checkOutAt: ist(16, 30), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0));
    expect(early.spanMinutes).toBe(450);
    expect(early.complete).toBe(false);
    expect(early.status).toBe('HALF_DAY');
    expect(early.spanShortBy).toBe(30);
    expect(early.leftEarlyBy).toBe(30);
    expect(early.leftInWindow).toBe(false);

    // 8h span but a 70-minute lunch eats into working time: net = 480 - 70 - 20 = 390 (30m short)
    const longLunch = evaluateDay({ checkInAt: ist(9, 0), checkOutAt: ist(17, 0), lunchMinutes: 70, breakMinutes: 20 }, ist(18, 0));
    expect(longLunch.spanShortBy).toBe(0);
    expect(longLunch.netShortBy).toBe(30);
    expect(longLunch.complete).toBe(false);
    expect(longLunch.lunchWithinAllowance).toBe(false);
    expect(longLunch.status).toBe('HALF_DAY');
  });

  it('marks a late arrival after 9:45 AM, even if the hours are completed', () => {
    const e = evaluateDay({ checkInAt: ist(10, 0), checkOutAt: ist(18, 20), lunchMinutes: 40, breakMinutes: 20 }, ist(19, 0));
    expect(e.complete).toBe(true);
    expect(e.arrivedOnTime).toBe(false);
    expect(e.arrivedLateBy).toBe(15);
    expect(e.status).toBe('LATE');
  });

  it('accepts arrival anywhere in the 9:00-9:45 window as on time', () => {
    expect(evaluateDay({ checkInAt: ist(9, 45) }, ist(9, 45)).arrivedOnTime).toBe(true);
    expect(evaluateDay({ checkInAt: ist(9, 46) }, ist(9, 46)).arrivedOnTime).toBe(false);
  });

  it('never lets lunch + break reduce net work below zero while a session is open', () => {
    const e = evaluateDay({ checkInAt: ist(9, 0), lunchMinutes: 600, breakMinutes: 0 }, ist(10, 0));
    expect(e.spanMinutes).toBe(60);
    expect(e.netMinutes).toBe(0);
    expect(e.complete).toBe(false);
  });

  it('treats an open day as still working, with minutes remaining', () => {
    const e = evaluateDay({ checkInAt: ist(9, 0), lunchMinutes: 15, breakMinutes: 0 }, ist(13, 0));
    expect(e.punchedIn).toBe(true);
    expect(e.punchedOut).toBe(false);
    expect(e.spanMinutes).toBe(240);
    expect(e.netMinutes).toBe(225);
    expect(e.status).toBeNull();
    expect(e.complete).toBe(false);
    expect(e.result).toContain('still working');
  });
});

describe('per-employee shift start', () => {
  it('keeps the standard 9:00 AM rules when no shift start is set', () => {
    const r = shiftRules(null);
    expect(r.isDefault).toBe(true);
    expect(r.shiftStart).toBe('09:00');
    expect(r.arrivalFromMin).toBe(540);
    expect(r.arrivalUntilMin).toBe(585); // 9:45 AM
    expect(r.requiredSpanMin).toBe(480);
    expect(r.requiredNetMin).toBe(420);
    expect(r.departureFromMin).toBe(1020); // 5:00 PM for everyone
    expect(r.departureUntilMin).toBe(1065); // 5:45 PM
    expect(r.officeEndMin).toBe(1050); // 5:30 PM
    expect(shiftRules('09:00')).toEqual(r);
  });

  it('moves the arrival cut-off and shortens the full day for an 11:30 start', () => {
    const r = shiftRules('11:30');
    expect(r.isDefault).toBe(false);
    expect(r.shiftStartMin).toBe(690);
    expect(r.arrivalFromMin).toBe(690); // arrive from 11:30 AM
    expect(r.arrivalUntilMin).toBe(735); // cut-off 12:15 PM (11:30 + 45 min)
    expect(r.requiredSpanMin).toBe(360); // 11:30 -> 5:30 = 6h in office
    expect(r.requiredNetMin).toBe(300); // minus 40m lunch + 20m break = 5h net
    expect(r.departureFromMin).toBe(1020); // departure window unchanged
    expect(r.departureUntilMin).toBe(1065);
  });

  it('never asks for more than the standard 8h span on an early shift', () => {
    const r = shiftRules('08:00');
    expect(r.arrivalUntilMin).toBe(525); // 8:45 AM
    expect(r.requiredSpanMin).toBe(480);
    expect(r.requiredNetMin).toBe(420);
  });

  it('parses and normalises shift start values safely', () => {
    expect(parseShiftStart('11:30')).toBe(690);
    expect(parseShiftStart('9:05')).toBe(545);
    expect(normaliseShiftStart('9:05')).toBe('09:05');
    expect(normaliseShiftStart('11:30')).toBe('11:30');
    for (const bad of ['', '  ', null, undefined, '25:00', '11:60', '11:30:00', 'noon', '03:00', '16:00', 1130]) {
      expect(parseShiftStart(bad)).toBeNull();
    }
    expect(normaliseShiftStart('')).toBeNull();
  });

  it('formats minutes-since-midnight as IST clock time', () => {
    expect(formatOfficeMinute(585)).toBe('9:45 AM');
    expect(formatOfficeMinute(690)).toBe('11:30 AM');
    expect(formatOfficeMinute(735)).toBe('12:15 PM');
    expect(formatOfficeMinute(1020)).toBe('5:00 PM');
    expect(formatOfficeMinute(0)).toBe('12:00 AM');
  });

  it('accepts an 11:30-12:15 arrival as on time for an 11:30 shift', () => {
    const shift = { shiftStart: '11:30' };
    expect(evaluateDay({ checkInAt: ist(11, 30) }, ist(11, 30), shift).arrivedOnTime).toBe(true);
    expect(evaluateDay({ checkInAt: ist(11, 45) }, ist(11, 45), shift).arrivedOnTime).toBe(true);
    const atCutOff = evaluateDay({ checkInAt: ist(12, 15) }, ist(12, 15), shift);
    expect(atCutOff.arrivedOnTime).toBe(true);
    expect(atCutOff.arrivedLateBy).toBe(0);
    const past = evaluateDay({ checkInAt: ist(12, 16) }, ist(12, 16), shift);
    expect(past.arrivedOnTime).toBe(false);
    expect(past.arrivedLateBy).toBe(1);
  });

  it('counts 11:30 AM to 5:30 PM (with lunch and break) as a full day for an 11:30 shift', () => {
    const e = evaluateDay({ checkInAt: ist(11, 30), checkOutAt: ist(17, 30), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0), { shiftStart: '11:30' });
    expect(e.spanMinutes).toBe(360);
    expect(e.netMinutes).toBe(300);
    expect(e.requiredSpanMin).toBe(360);
    expect(e.requiredNetMin).toBe(300);
    expect(e.complete).toBe(true);
    expect(e.arrivedOnTime).toBe(true);
    expect(e.status).toBe('PRESENT');
    expect(e.result).toContain('full day');
  });

  it('marks a 11:30-shift employee late only after 12:15 PM', () => {
    const ok = evaluateDay({ checkInAt: ist(11, 45), checkOutAt: ist(17, 45), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0), { shiftStart: '11:30' });
    expect(ok.status).toBe('PRESENT');
    const late = evaluateDay({ checkInAt: ist(12, 30), checkOutAt: ist(17, 45), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0), { shiftStart: '11:30' });
    expect(late.arrivedOnTime).toBe(false);
    expect(late.arrivedLateBy).toBe(15);
    expect(late.status).toBe('LATE');
    expect(late.complete).toBe(false); // 5h 15m span is under the 6h requirement
  });

  it('treats leaving at 5:00 PM on an 11:30 shift as a short day', () => {
    const e = evaluateDay({ checkInAt: ist(11, 30), checkOutAt: ist(17, 0), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0), { shiftStart: '11:30' });
    expect(e.spanMinutes).toBe(330);
    expect(e.spanShortBy).toBe(30);
    expect(e.complete).toBe(false);
    expect(e.status).toBe('HALF_DAY');
  });

  it('does not change anything for employees without a shift start', () => {
    const plain = evaluateDay({ checkInAt: ist(9, 45), checkOutAt: ist(17, 45), lunchMinutes: 40, breakMinutes: 20 }, ist(18, 0));
    expect(plain.spanMinutes).toBe(480);
    expect(plain.status).toBe('PRESENT');
    expect(plain.requiredSpanMin).toBe(480);
    const late = evaluateDay({ checkInAt: ist(10, 0), checkOutAt: ist(18, 20), lunchMinutes: 40, breakMinutes: 20 }, ist(19, 0), { shiftStart: null });
    expect(late.status).toBe('LATE');
    expect(late.arrivedLateBy).toBe(15);
  });

  it('describes the custom shift in the blurb and keeps the standard blurb for the default', () => {
    expect(policyBlurb()).toContain('9:00 and 9:45 AM');
    const blurb = policyBlurb('11:30');
    expect(blurb).toContain('11:30 AM');
    expect(blurb).toContain('12:15 PM');
    expect(blurb).toContain('6h 00m');
    expect(blurb).toContain('5h 00m');
  });
});
