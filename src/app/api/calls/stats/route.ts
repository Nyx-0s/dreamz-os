import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function startOfTodayIST() {
  // IST is UTC+5:30
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const istStart = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0));
  return new Date(istStart.getTime() - istOffsetMs);
}
function endOfTodayIST() {
  const s = startOfTodayIST();
  return new Date(s.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('calls.read').catch(async () => await requirePermission('calls.*'));
    const { searchParams } = new URL(req.url);
    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');
    const from = fromParam ? new Date(fromParam) : startOfTodayIST();
    const to = toParam ? (() => { const d = new Date(toParam); d.setHours(23,59,59,999); return d; })() : endOfTodayIST();
    const employeeIdFilter = searchParams.get('employeeId') || undefined;

    const scope: any = { startedAt: { gte: from, lte: to } };
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
      if (!self) return ok({ range: { from, to }, totals: { calls: 0, durationSeconds: 0 }, byEmployee: [] });
      scope.employeeId = self.id;
    } else if (employeeIdFilter) {
      scope.employeeId = employeeIdFilter;
    }

    const logs = await prisma.callLog.findMany({
      where: scope,
      select: { employeeId: true, durationSeconds: true, direction: true, status: true, startedAt: true, phoneNumber: true, employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true, department: true, designation: true } } },
    });

    const map = new Map<string, any>();
    for (const l of logs) {
      const k = l.employeeId;
      if (!map.has(k)) map.set(k, { employee: l.employee, calls: 0, inbound: 0, outbound: 0, missed: 0, connected: 0, durationSeconds: 0, uniqueNumbers: new Set<string>() });
      const r = map.get(k);
      r.calls += 1;
      r.durationSeconds += l.durationSeconds || 0;
      if (l.direction === 'INBOUND') r.inbound += 1;
      if (l.direction === 'OUTBOUND') r.outbound += 1;
      if (l.direction === 'MISSED' || l.status === 'MISSED') r.missed += 1;
      if (l.status === 'CONNECTED' || (l.durationSeconds || 0) > 0) r.connected += 1;
      if (l.phoneNumber) r.uniqueNumbers.add(l.phoneNumber);
    }

    const byEmployee = Array.from(map.values()).map(r => ({ ...r, uniqueNumbers: r.uniqueNumbers.size })).sort((a,b)=> b.calls - a.calls || b.durationSeconds - a.durationSeconds);
    const totals = byEmployee.reduce((acc, r) => ({ calls: acc.calls + r.calls, durationSeconds: acc.durationSeconds + r.durationSeconds, connected: acc.connected + r.connected, missed: acc.missed + r.missed }), { calls: 0, durationSeconds: 0, connected: 0, missed: 0 });

    return ok({ range: { from, to }, totals, byEmployee });
  } catch (e) { return handleApiError(e); }
}
