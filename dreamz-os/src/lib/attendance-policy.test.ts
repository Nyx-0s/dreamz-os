import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_POLICY, evaluateDay, formatMinutes, formatOfficeTime, officeDateKey,
  officeDayStartUtc, officeMinutesOfDay,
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
