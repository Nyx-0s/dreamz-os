import { prisma } from '@/lib/prisma';

/**
 * Dreamz Power leave policy (owner-set):
 *  - One kind of leave only: paid leave. There are no casual/sick/earned/unpaid buckets.
 *  - 1 paid leave is earned per calendar month; 12 in a full year.
 *  - Unused paid leave carries forward to later years, capped at 3 days.
 *  - Usage = approved leave requests (legacy leave types still count as paid usage so old data keeps working).
 */
export const LEAVE_POLICY = {
  leaveType: 'PAID',
  label: 'Paid leave',
  perMonth: 1,
  maxPerYear: 12,
  carryForwardCap: 3,
  /** How many prior years are examined when working out the carried-forward balance. */
  historyYears: 5,
} as const;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function leaveDays(start: Date | string, end: Date | string): number {
  const a = new Date(start).getTime();
  const b = new Date(end).getTime();
  return Math.max(1, Math.round((b - a) / MS_PER_DAY) + 1);
}

/** Paid leave earned so far in `year`: 1 per month elapsed, 12 once the year is over. */
export function accruedForYear(year: number, now: Date = new Date()): number {
  const y = now.getFullYear();
  if (year < y) return LEAVE_POLICY.maxPerYear;
  if (year > y) return 0;
  return Math.min(LEAVE_POLICY.maxPerYear, (now.getMonth() + 1) * LEAVE_POLICY.perMonth);
}

export type PaidLeaveSummary = {
  leaveType: 'PAID';
  year: number;
  policy: { perMonth: number; maxPerYear: number; carryForwardCap: number };
  /** Days earned so far this year (1 per elapsed month, 12 in a full year). */
  accruedThisYear: number;
  /** Unused days carried in from last year (0..carryForwardCap). */
  carryForward: number;
  /** accruedThisYear + carryForward — the days available this year. */
  allowance: number;
  usedDays: number;
  remaining: number;
};

/** Approved paid-leave days taken by an employee in a calendar year (all leave types count as paid usage). */
export async function usedPaidDaysInYear(employeeId: string, year: number): Promise<number> {
  const rows = await prisma.leaveRequest.findMany({
    where: {
      employeeId,
      status: 'APPROVED',
      startDate: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lt: new Date(`${year + 1}-01-01T00:00:00.000Z`) },
    },
    select: { startDate: true, endDate: true },
  });
  return rows.reduce((sum, r) => sum + leaveDays(r.startDate, r.endDate), 0);
}

/**
 * Carry-forward into `year`: start from a zero balance `historyYears` ago and roll each
 * year's unused days forward, capped at carryForwardCap.
 */
export async function carryForwardIntoYear(employeeId: string, year: number, now: Date = new Date()): Promise<number> {
  const first = year - LEAVE_POLICY.historyYears;
  let carry = 0;
  for (let y = first; y < year; y++) {
    const used = await usedPaidDaysInYear(employeeId, y);
    carry = Math.min(LEAVE_POLICY.carryForwardCap, Math.max(0, accruedForYear(y, now) + carry - used));
  }
  return carry;
}

export async function getPaidLeaveSummary(employeeId: string, year: number, now: Date = new Date()): Promise<PaidLeaveSummary> {
  const [carryForward, usedDays] = await Promise.all([
    carryForwardIntoYear(employeeId, year, now),
    usedPaidDaysInYear(employeeId, year),
  ]);
  const accruedThisYear = accruedForYear(year, now);
  const allowance = accruedThisYear + carryForward;
  return {
    leaveType: 'PAID',
    year,
    policy: { perMonth: LEAVE_POLICY.perMonth, maxPerYear: LEAVE_POLICY.maxPerYear, carryForwardCap: LEAVE_POLICY.carryForwardCap },
    accruedThisYear,
    carryForward,
    allowance,
    usedDays,
    remaining: Math.max(0, allowance - usedDays),
  };
}

/** Keeps the LeaveBalance tracking row for the single PAID bucket in sync with the computed policy. */
export async function syncPaidLeaveBalanceRow(employeeId: string, year: number, summary?: PaidLeaveSummary) {
  const s = summary || (await getPaidLeaveSummary(employeeId, year));
  const rec = await prisma.leaveBalance.upsert({
    where: { employeeId_leaveType_year: { employeeId, leaveType: LEAVE_POLICY.leaveType, year } },
    create: { employeeId, leaveType: LEAVE_POLICY.leaveType, year, balance: s.remaining },
    update: { balance: s.remaining },
  });
  return { rec, summary: s };
}

export function policyBlurb(): string {
  return `${LEAVE_POLICY.perMonth} paid leave per month (${LEAVE_POLICY.maxPerYear} per year); unused days carry forward up to ${LEAVE_POLICY.carryForwardCap} days. No other leave types.`;
}
