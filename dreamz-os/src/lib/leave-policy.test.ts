import { describe, expect, it } from 'vitest';
import { LEAVE_POLICY, accruedForYear, leaveDays } from './leave-policy';

describe('leave policy (paid leave only)', () => {
  it('is a single paid-leave bucket: 1 per month, 12 per year, carry-forward capped at 3', () => {
    expect(LEAVE_POLICY.leaveType).toBe('PAID');
    expect(LEAVE_POLICY.perMonth).toBe(1);
    expect(LEAVE_POLICY.maxPerYear).toBe(12);
    expect(LEAVE_POLICY.carryForwardCap).toBe(3);
  });

  it('accrues one paid leave per elapsed month in the current year', () => {
    expect(accruedForYear(2026, new Date('2026-01-15T00:00:00Z'))).toBe(1);
    expect(accruedForYear(2026, new Date('2026-06-30T00:00:00Z'))).toBe(6);
    expect(accruedForYear(2026, new Date('2026-12-18T00:00:00Z'))).toBe(12);
    expect(accruedForYear(2026, new Date('2026-12-31T23:59:59Z'))).toBe(12);
  });

  it('gives a full 12 days for past years and nothing for future years', () => {
    expect(accruedForYear(2025, new Date('2026-12-18T00:00:00Z'))).toBe(12);
    expect(accruedForYear(2027, new Date('2026-12-18T00:00:00Z'))).toBe(0);
  });

  it('counts leave days inclusively', () => {
    expect(leaveDays('2026-12-22', '2026-12-22')).toBe(1);
    expect(leaveDays('2026-12-22', '2026-12-24')).toBe(3);
  });
});
