import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { hasPermission, isManagerRole, isFinanceApprover, crmScopeWhere, leadScopeWhere, type SessionUser } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');
  const user = session.user as unknown as SessionUser;
  if (!hasPermission(user, 'reports.*')) {
    return (
      <div className="card p-6">
        <h1 className="text-xl font-bold">Reports are restricted</h1>
        <p className="text-sm text-slate-500 mt-2">Your role does not include reporting access. Ask an administrator if you need it.</p>
      </div>
    );
  }
  const isManager = isManagerRole(user);
  const canFinance = hasPermission(user, 'finance.*') || isFinanceApprover(user);
  const canHr = hasPermission(user, 'hrms.*') || isFinanceApprover(user);
  const canCalls = isManager || hasPermission(user, 'calls.*');
  const caseScope = isManager ? {} : await crmScopeWhere(user);
  // Lead figures include sheet leads only for Super Admin or the people personally granted that sheet.
  const leadScope = await leadScopeWhere(user);

  const now = new Date();
  const todayStart = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) + 'T00:00:00+05:30');
  const leadWhere: any = { AND: [{ deletedAt: null }, leadScope] };
  const [leadsTotal, leadsConverted, leadsByStatus, leadsByVertical, casesOpen, casesByVertical, paymentsReceived, refunds, charges, attendance, employees, tasksOverdue, counsellors, leadsForSource, todayCalls, callByEmployee] = await Promise.all([
    prisma.lead.count({ where: leadWhere }),
    prisma.lead.count({ where: { AND: [leadWhere, { status: 'CONVERTED' }] } }),
    prisma.lead.groupBy({ by: ['status'], _count: { _all: true }, where: leadWhere }),
    prisma.lead.groupBy({ by: ['vertical'], _count: { _all: true }, where: leadWhere }),
    prisma.caseRecord.count({ where: { AND: [{ deletedAt: null }, caseScope, { status: { in: ['OPEN', 'IN_PROGRESS'] } }] } }),
    prisma.caseRecord.groupBy({ by: ['vertical', 'status'], _count: { _all: true }, where: { AND: [{ deletedAt: null }, caseScope] } }),
    canFinance ? prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'RECEIVED' } }) : Promise.resolve({ _sum: { amount: 0 } }),
    canFinance ? prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'REFUNDED' } }) : Promise.resolve({ _sum: { amount: 0 } }),
    canFinance ? prisma.charge.findMany({ include: { allocations: { include: { payment: true } } } }) : Promise.resolve([] as any[]),
    canHr ? prisma.attendanceRecord.groupBy({ by: ['status'], _count: { _all: true } }) : Promise.resolve([] as any[]),
    canHr ? prisma.employee.count({ where: { deletedAt: null, status: 'ACTIVE' } }) : Promise.resolve(0),
    prisma.task.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, dueAt: { lte: now }, ...(isManager ? {} : { OR: [{ assigneeId: user.id }, { createdById: user.id }] }) } }),
    isManager
      ? prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true, roles: { include: { role: true } }, _count: { select: { ownedLeads: true, ownedCases: true, interactions: true } } }, take: 50 })
      : prisma.user.findMany({ where: { id: user.id }, select: { id: true, name: true, roles: { include: { role: true } }, _count: { select: { ownedLeads: true, ownedCases: true, interactions: true } } } }),
    prisma.lead.findMany({ where: leadWhere, select: { status: true, source: { select: { name: true } } } }),
    canCalls ? (prisma as any).callLog.count({ where: { startedAt: { gte: todayStart } } }).catch(() => 0) : Promise.resolve(0),
    canCalls ? (prisma as any).callLog.findMany({ where: { startedAt: { gte: todayStart } }, select: { durationSeconds: true, employee: { select: { firstName: true, lastName: true, designation: true, department: true } }, status: true } }).catch(() => []) : Promise.resolve([]),
  ]);

  const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
  const sourceMap: Record<string, any> = {};
  for (const l of leadsForSource as any[]) {
    const name = l.source?.name || 'Unknown';
    sourceMap[name] = sourceMap[name] || { name, total: 0, converted: 0, lost: 0, contacted: 0, new: 0 };
    sourceMap[name].total++;
    const st = String(l.status || '').toUpperCase();
    if (st === 'CONVERTED') sourceMap[name].converted++;
    if (st === 'LOST') sourceMap[name].lost++;
    if (st === 'CONTACTED') sourceMap[name].contacted++;
    if (st === 'NEW') sourceMap[name].new++;
  }
  const sourceRows: any[] = Object.values(sourceMap).map((r: any) => ({ ...r, convRate: pct(r.converted, r.total) })).sort((a: any, b: any) => b.total - a.total);

  const callMap: Record<string, any> = {};
  for (const c of ((callByEmployee as any[]) || [])) {
    const name = ((c.employee?.firstName || '') + ' ' + (c.employee?.lastName || '')).trim() || 'Unknown';
    callMap[name] = callMap[name] || { name, role: c.employee?.designation || c.employee?.department || '-', calls: 0, connected: 0, missed: 0, duration: 0 };
    callMap[name].calls++;
    callMap[name].duration += Number(c.durationSeconds || 0);
    if (c.status === 'CONNECTED') callMap[name].connected++;
    if (c.status === 'MISSED') callMap[name].missed++;
  }
  const callRows: any[] = Object.values(callMap).sort((a: any, b: any) => b.calls - a.calls);

  const outstanding = charges.reduce((s: number, c: any) => { const paid = c.allocations.filter((a: any) => a.payment.status === 'RECEIVED').reduce((a: number, x: any) => a + Number(x.amount), 0); return s + Math.max(0, Number(c.amount) - paid); }, 0);
  const totalCharged = charges.reduce((s: number, c: any) => s + Number(c.amount), 0);
  const received = Number(paymentsReceived._sum.amount || 0);
  const refundedAmt = Number(refunds._sum.amount || 0);
  const conversionRate = leadsTotal ? Math.round((leadsConverted / leadsTotal) * 100) : 0;

  const cards: [string, string][] = [
    ['Lead conversion', `${conversionRate}% (${leadsConverted}/${leadsTotal})`],
    ['Open cases', String(casesOpen)],
  ];
  if (canFinance) cards.push(['Collections (net)', `₹${(received - refundedAmt).toLocaleString('en-IN')}`], ['Outstanding', `₹${outstanding.toLocaleString('en-IN')}`]);
  else cards.push(['Overdue tasks', String(tasksOverdue)]);

  return <div className="space-y-6">
    <div>
      <h1 className="text-2xl font-bold">Reports &amp; Dashboards</h1>
      <p className="text-sm text-slate-500">Live data from your database. {isManager ? 'Organisation-wide view.' : 'Scoped to your own records and team.'}</p>
    </div>

    <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map(([l, v]) => <div key={l} className="card p-5"><div className="text-sm text-slate-500">{l}</div><div className="text-2xl font-bold mt-2 break-words">{v}</div></div>)}
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Leads by status</h2><div className="space-y-2">{leadsByStatus.map((s: any) => <div key={s.status} className="flex justify-between text-sm border-b py-2"><span>{s.status}</span><span className="font-medium">{s._count._all}</span></div>)}{leadsByStatus.length === 0 && <div className="text-sm text-slate-500">No leads yet.</div>}</div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Leads by vertical</h2><div className="space-y-2">{leadsByVertical.map((s: any) => <div key={s.vertical} className="flex justify-between text-sm border-b py-2"><span>{s.vertical}</span><span className="font-medium">{s._count._all}</span></div>)}{leadsByVertical.length === 0 && <div className="text-sm text-slate-500">No leads yet.</div>}</div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-1">Lead quality by source</h2><p className="text-xs text-slate-500 mb-3">Which source brings leads and how many convert.</p><div className="overflow-x-auto"><table className="table"><thead><tr><th>Source</th><th>Total</th><th>New</th><th>Contacted</th><th>Converted</th><th>Lost</th><th>Conv. rate</th></tr></thead><tbody>{sourceRows.map((r: any) => <tr key={r.name}><td className="font-medium">{r.name}</td><td>{r.total}</td><td>{r.new}</td><td>{r.contacted}</td><td>{r.converted}</td><td>{r.lost}</td><td>{r.convRate}%</td></tr>)}{sourceRows.length === 0 && <tr><td colSpan={7} className="py-4 text-slate-500">No leads yet.</td></tr>}</tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Cases by vertical &amp; status</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Vertical</th><th>Status</th><th>Count</th></tr></thead><tbody>{casesByVertical.map((c: any, i: number) => <tr key={i}><td>{c.vertical}</td><td><span className="badge">{c.status}</span></td><td>{c._count._all}</td></tr>)}{casesByVertical.length === 0 && <tr><td colSpan={3} className="py-4 text-slate-500">No cases.</td></tr>}</tbody></table></div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Collections / finance</h2>
        {canFinance ? (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b py-2"><span>Total charged</span><span>₹{totalCharged.toLocaleString('en-IN')}</span></div>
            <div className="flex justify-between border-b py-2"><span>Received</span><span>₹{received.toLocaleString('en-IN')}</span></div>
            <div className="flex justify-between border-b py-2"><span>Refunded</span><span>₹{refundedAmt.toLocaleString('en-IN')}</span></div>
            <div className="flex justify-between border-b py-2"><span>Outstanding</span><span>₹{outstanding.toLocaleString('en-IN')}</span></div>
            <div className="flex justify-between border-b py-2"><span>Overdue tasks</span><span>{tasksOverdue}</span></div>
          </div>
        ) : <p className="text-sm text-slate-500">Finance figures are visible to Finance, MD and CEO roles only.</p>}
      </div>
      <div className="card p-5">
        <h2 className="font-semibold mb-3">Attendance &amp; workforce</h2>
        {canHr ? (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between border-b py-2"><span>Active employees</span><span>{employees}</span></div>
            {attendance.map((a: any) => <div key={a.status} className="flex justify-between border-b py-2"><span>{a.status}</span><span>{a._count._all}</span></div>)}
            {attendance.length === 0 && <div className="text-slate-500">No attendance records yet.</div>}
          </div>
        ) : <p className="text-sm text-slate-500">Workforce figures are visible to HR, MD and CEO roles only.</p>}
      </div>
    </div>

    <div className="card p-5">
      <h2 className="font-semibold mb-3">Team productivity</h2>
      <div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Roles</th><th>Leads</th><th>Cases</th><th>Interactions</th></tr></thead><tbody>{counsellors.map((u: any) => <tr key={u.id}><td>{u.name}</td><td className="text-xs">{u.roles.map((r: any) => r.role.name).join(', ')}</td><td>{u._count.ownedLeads}</td><td>{u._count.ownedCases}</td><td>{u._count.interactions}</td></tr>)}</tbody></table></div>
    </div>

    {canCalls && (
      <div className="card p-5"><h2 className="font-semibold mb-1">Calling activity (today)</h2><p className="text-xs text-slate-500 mb-3">From the official-phone call sync. Today total calls: {todayCalls}.</p><div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>Role/Dept</th><th>Calls</th><th>Connected</th><th>Missed</th><th>Talk time</th></tr></thead><tbody>{callRows.map((r: any) => <tr key={r.name}><td>{r.name}</td><td className="text-xs">{r.role}</td><td>{r.calls}</td><td>{r.connected}</td><td>{r.missed}</td><td>{Math.floor(r.duration / 60)}m {r.duration % 60}s</td></tr>)}{callRows.length === 0 && <tr><td colSpan={6} className="py-4 text-slate-500">No call logs synced today.</td></tr>}</tbody></table></div></div>
    )}
  </div>;
}
