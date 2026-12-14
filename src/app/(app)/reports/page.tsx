import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');
  const roles = ((session.user as any).roles || []) as string[];
  const isManager = roles.some(r => ['Super Admin','MD','Operations Manager','Department Head','HR Manager','Finance'].includes(r));

  const now = new Date();
  const [leadsTotal, leadsConverted, leadsByStatus, leadsByVertical, casesOpen, casesByVertical, paymentsReceived, refunds, charges, attendance, employees, tasksOverdue, counsellorStats] = await Promise.all([
    prisma.lead.count({ where: { deletedAt: null } }),
    prisma.lead.count({ where: { deletedAt: null, status: 'CONVERTED' } }),
    prisma.lead.groupBy({ by: ['status'], _count: { _all: true }, where: { deletedAt: null } }),
    prisma.lead.groupBy({ by: ['vertical'], _count: { _all: true }, where: { deletedAt: null } }),
    prisma.caseRecord.count({ where: { deletedAt: null, status: { in: ['OPEN','IN_PROGRESS'] } } }),
    prisma.caseRecord.groupBy({ by: ['vertical', 'status'], _count: { _all: true }, where: { deletedAt: null } }),
    prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'RECEIVED' } }),
    prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'REFUNDED' } }),
    prisma.charge.findMany({ include: { allocations: { include: { payment: true } } } }),
    prisma.attendanceRecord.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.employee.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.task.count({ where: { status: { in: ['OPEN','IN_PROGRESS'] }, dueAt: { lte: now } } }),
    prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true, roles: { include: { role: true } }, _count: { select: { ownedLeads: true, ownedCases: true, interactions: true } } }, take: 50 }),
  ]);

  const outstanding = charges.reduce((s,c)=>{ const paid=c.allocations.filter(a=>a.payment.status==='RECEIVED').reduce((a,x)=>a+Number(x.amount),0); return s + Math.max(0, Number(c.amount)-paid); },0);
  const totalCharged = charges.reduce((s,c)=>s+Number(c.amount),0);
  const received = Number(paymentsReceived._sum.amount || 0);
  const refunded = Number(refunds._sum.amount || 0);
  const conversionRate = leadsTotal ? Math.round((leadsConverted / leadsTotal) * 100) : 0;

  return <div className="space-y-6">
    <div>
      <h1 className="text-2xl font-bold">Reports & Dashboards</h1>
      <p className="text-sm text-slate-500">Role-based operational reporting (real DB data). {isManager ? 'Manager/MD view.' : 'Staff view.'}</p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
      {[['Lead conversion', `${conversionRate}% (${leadsConverted}/${leadsTotal})`],['Pending applications/open cases', String(casesOpen)],['Collections (net)', `₹${(received-refunded).toLocaleString('en-IN')}`],['Outstanding', `₹${outstanding.toLocaleString('en-IN')}`]].map(([l,v])=> <div key={String(l)} className="card p-5"><div className="text-sm text-slate-500">{l}</div><div className="text-2xl font-bold mt-2">{v}</div></div>)}
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Lead conversion by status</h2><div className="space-y-2">{leadsByStatus.map(s=><div key={s.status} className="flex justify-between text-sm border-b py-2"><span>{s.status}</span><span className="font-medium">{s._count._all}</span></div>)}</div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Lead conversion by vertical</h2><div className="space-y-2">{leadsByVertical.map(s=><div key={s.vertical} className="flex justify-between text-sm border-b py-2"><span>{s.vertical}</span><span className="font-medium">{s._count._all}</span></div>)}</div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Pending applications / cases by vertical</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Vertical</th><th>Status</th><th>Count</th></tr></thead><tbody>{casesByVertical.map((c,i)=><tr key={i}><td>{c.vertical}</td><td>{c.status}</td><td>{c._count._all}</td></tr>)}{casesByVertical.length===0 && <tr><td colSpan={3} className="py-4 text-slate-500">No cases.</td></tr>}</tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Collections / finance</h2><div className="space-y-2 text-sm"><div className="flex justify-between border-b py-2"><span>Total charged</span><span>₹{totalCharged.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Received</span><span>₹{received.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Refunded</span><span>₹{refunded.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Outstanding</span><span>₹{outstanding.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Overdue tasks</span><span>{tasksOverdue}</span></div></div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Counsellor / employee productivity</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Roles</th><th>Leads</th><th>Cases</th><th>Interactions</th></tr></thead><tbody>{counsellorStats.map(u=><tr key={u.id}><td>{u.name}</td><td className="text-xs">{u.roles.map(r=>r.role.name).join(', ')}</td><td>{u._count.ownedLeads}</td><td>{u._count.ownedCases}</td><td>{u._count.interactions}</td></tr>)}</tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Attendance & employee activity</h2><div className="space-y-2 text-sm mb-4"><div className="flex justify-between border-b py-2"><span>Active employees</span><span>{employees}</span></div>{attendance.map(a=><div key={a.status} className="flex justify-between border-b py-2"><span>{a.status}</span><span>{a._count._all}</span></div>)}{attendance.length===0 && <div className="text-slate-500">No attendance records yet.</div>}</div></div>
    </div>
  </div>;
}
