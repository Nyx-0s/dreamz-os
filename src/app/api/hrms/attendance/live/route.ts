import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requireUser, getSelfEmployee } from '@/lib/rbac';
import { officeDateKey, officeDayStartUtc, officeDayEndUtc, officeDayRecordDate } from '@/lib/attendance-policy';

// Live "who's in right now" board for the whole team.
// Any signed-in user can call this (Super Admin, MD/CEO and employees all see the same
// board): today's attendance marks + any lunch/break that is still open, turned into one
// simple state per active employee. Deliberately minimal - names, department, designation,
// state and times only. No coordinates, distances, device or salary data is returned.

export const dynamic = 'force-dynamic';

type LiveState = 'IN' | 'LUNCH' | 'BREAK' | 'OUT' | 'LEAVE' | 'PRESENT' | 'ABSENT' | 'NOT_MARKED';

const STATE_RANK: Record<LiveState, number> = {
  IN: 0, LUNCH: 1, BREAK: 2, PRESENT: 3, LEAVE: 4, OUT: 5, ABSENT: 6, NOT_MARKED: 7,
};

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

export async function GET() {
  try {
    const user = await requireUser();
    const now = new Date();
    const dateKey = officeDateKey(now);
    const dayStart = officeDayStartUtc(dateKey);
    const dayEnd = officeDayEndUtc(dateKey);
    const me = await getSelfEmployee(user);

    const employees = await prisma.employee.findMany({
      where: { deletedAt: null, status: 'ACTIVE' },
      select: { id: true, firstName: true, lastName: true, department: true, designation: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    const ids = employees.map((e) => e.id);

    const counts = { in: 0, lunch: 0, break: 0, out: 0, leave: 0, present: 0, absent: 0, notMarked: 0, total: 0 };
    if (ids.length === 0) {
      return ok({ date: dateKey, serverNow: now.toISOString(), meEmployeeId: me?.id || null, counts, employees: [] });
    }

    const [records, openBreaks]: [any[], any[]] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { employeeId: { in: ids }, date: officeDayRecordDate(dateKey) },
        select: { id: true, employeeId: true, status: true, checkInAt: true, checkOutAt: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      (prisma as any).breakRecord.findMany({
        where: { employeeId: { in: ids }, startedAt: { gte: dayStart, lt: dayEnd }, endedAt: null },
        select: { id: true, employeeId: true, type: true, startedAt: true },
        orderBy: { startedAt: 'asc' },
      }),
    ]);

    // Latest attendance row of the day wins (same rule as the employee's own attendance card).
    const recByEmp = new Map<string, any>();
    for (const r of records) if (r.employeeId) recByEmp.set(r.employeeId, r);
    // First still-open lunch/break of the day; lunch takes priority if both were somehow left open.
    const openByEmp = new Map<string, any>();
    for (const b of openBreaks) {
      if (!b.employeeId) continue;
      const prev = openByEmp.get(b.employeeId);
      if (!prev || (prev.type !== 'LUNCH' && b.type === 'LUNCH')) openByEmp.set(b.employeeId, b);
    }

    const team = employees.map((e) => {
      const rec = recByEmp.get(e.id);
      const open = openByEmp.get(e.id);
      let state: LiveState = 'NOT_MARKED';
      let since: Date | null = null;
      if (rec?.status === 'LEAVE') {
        state = 'LEAVE';
      } else if (rec?.checkOutAt) {
        state = 'OUT';
        since = rec.checkOutAt;
      } else if (rec?.checkInAt && open) {
        state = open.type === 'LUNCH' ? 'LUNCH' : 'BREAK';
        since = open.startedAt;
      } else if (rec?.checkInAt) {
        state = 'IN';
        since = rec.checkInAt;
      } else if (rec?.status === 'ABSENT') {
        state = 'ABSENT';
      } else if (rec) {
        // Marked present by HR without a self punch - show it as such rather than "not marked".
        state = 'PRESENT';
      }
      if (state === 'IN') counts.in += 1;
      else if (state === 'LUNCH') counts.lunch += 1;
      else if (state === 'BREAK') counts.break += 1;
      else if (state === 'OUT') counts.out += 1;
      else if (state === 'LEAVE') counts.leave += 1;
      else if (state === 'PRESENT') counts.present += 1;
      else if (state === 'ABSENT') counts.absent += 1;
      else counts.notMarked += 1;

      return {
        id: e.id,
        name: `${e.firstName} ${e.lastName || ''}`.trim(),
        department: e.department || null,
        designation: e.designation || null,
        state,
        since: iso(since),
        checkInAt: iso(rec?.checkInAt),
        checkOutAt: iso(rec?.checkOutAt),
        hrStatus: rec?.status || null,
        isSelf: !!me && me.id === e.id,
      };
    });
    counts.total = team.length;

    team.sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || a.name.localeCompare(b.name));

    return ok({
      date: dateKey,
      serverNow: now.toISOString(),
      meEmployeeId: me?.id || null,
      counts,
      employees: team,
    });
  } catch (e) {
    return handleApiError(e);
  }
}
