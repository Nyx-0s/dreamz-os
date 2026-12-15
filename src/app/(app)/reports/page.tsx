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
  const todayStart = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) + 'T00:00:00+05:30');
  const [leadsTotal, leadsConverted, leadsByStatus, leadsByVertical, casesOpen, casesByVertical, paymentsReceived, refunds, charges, attendance, employees, tasksOverdue, counsellorStats, leadsBySource, campaignLeads, todayCalls, callByEmployee] = await Promise.all([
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
    prisma.lead.findMany({ where: { deletedAt: null }, select: { status:true, source: { select: { name:true } } } }),
    prisma.lead.findMany({ where: { deletedAt: null }, select: { status:true, campaign: { select: { name:true, channel:true } } } }),
    (prisma as any).callLog.count({ where: { startedAt: { gte: todayStart } } }).catch(()=>0),
    (prisma as any).callLog.findMany({ where: { startedAt: { gte: todayStart } }, select: { durationSeconds:true, employee: { select: { firstName:true, lastName:true, designation:true, department:true } }, status:true } }).catch(()=>[]),
  ]);

  function pct(n:number,d:number){ return d ? Math.round((n/d)*100) : 0; }
  const sourceMap: Record<string, any> = {};
  for (const l of (leadsBySource as any[])) {
    const name = l.source?.name || 'Unknown';
    sourceMap[name] = sourceMap[name] || { name, total:0, converted:0, won:0, lost:0, contacted:0, new:0 };
    sourceMap[name].total++;
    const st = String(l.status || '').toUpperCase();
    if (st === 'CONVERTED') sourceMap[name].converted++;
    if (st === 'WON') sourceMap[name].won++;
    if (st === 'LOST') sourceMap[name].lost++;
    if (st === 'CONTACTED') sourceMap[name].contacted++;
    if (st === 'NEW') sourceMap[name].new++;
  }
  const sourceRows: any[] = Object.values(sourceMap).map((r:any)=>({ ...r, convRate: pct(r.converted + r.won, r.total) })).sort((a:any,b:any)=>b.total-a.total);

  const campaignMap: Record<string, any> = {};
  for (const l of (campaignLeads as any[])) {
    const name = l.campaign ? (l.campaign.name + (l.campaign.channel ? ' ('+l.campaign.channel+')' : '')) : 'No campaign';
    campaignMap[name] = campaignMap[name] || { name, total:0, converted:0, won:0, lost:0, contacted:0, new:0 };
    campaignMap[name].total++;
    const st = String(l.status || '').toUpperCase();
    if (st === 'CONVERTED') campaignMap[name].converted++;
    if (st === 'WON') campaignMap[name].won++;
    if (st === 'LOST') campaignMap[name].lost++;
    if (st === 'CONTACTED') campaignMap[name].contacted++;
    if (st === 'NEW') campaignMap[name].new++;
  }
  const campaignRows: any[] = Object.values(campaignMap).map((r:any)=>({ ...r, convRate: pct(r.converted + r.won, r.total) })).sort((a:any,b:any)=>b.total-a.total);

  const callMap: Record<string, any> = {};
  for (const c of ((callByEmployee as any[]) || [])) {
    const name = ((c.employee?.firstName || '') + ' ' + (c.employee?.lastName || '')).trim() || 'Unknown';
    callMap[name] = callMap[name] || { name, role: c.employee?.designation || c.employee?.department || '-', calls:0, connected:0, missed:0, duration:0 };
    callMap[name].calls++;
    callMap[name].duration += Number(c.durationSeconds || 0);
    if (c.status === 'CONNECTED') callMap[name].connected++;
    if (c.status === 'MISSED') callMap[name].missed++;
  }
  const callRows: any[] = Object.values(callMap).sort((a:any,b:any)=>b.calls-a.calls);

  const outstanding = charges.reduce((s,c)=>{ const paid=c.allocations.filter(a=>a.payment.status==='RECEIVED').reduce((a,x)=>a+Number(x.amount),0); return s + Math.max(0, Number(c.amount)-paid); },0);
  const totalCharged = charges.reduce((s,c)=>s+Number(c.amount),0);
  const received = Number(paymentsReceived._sum.amount || 0);
  const refundedAmt = Number(refunds._sum.amount || 0);
  const conversionRate = leadsTotal ? Math.round((leadsConverted / leadsTotal) * 100) : 0;

  return <div className="space-y-6">
    <div>
      <h1 className="text-2xl font-bold">Reports & Dashboards</h1>
      <p className="text-sm text-slate-500">Role-based operational reporting (real DB data). {isManager ? 'Manager/MD view.' : 'Staff view.'}</p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
      {[['Lead conversion', `${conversionRate}% (${leadsConverted}/${leadsTotal})`],['Pending applications/open cases', String(casesOpen)],['Collections (net)', `Rs ${(received-refundedAmt).toLocaleString('en-IN')}`],['Outstanding', `Rs ${outstanding.toLocaleString('en-IN')}`]].map(([l,v])=> <div key={String(l)} className="card p-5"><div className="text-sm text-slate-500">{l}</div><div className="text-2xl font-bold mt-2">{v}</div></div>)}
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Lead conversion by status</h2><div className="space-y-2">{leadsByStatus.map(s=><div key={s.status} className="flex justify-between text-sm border-b py-2"><span>{s.status}</span><span className="font-medium">{s._count._all}</span></div>)}</div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Lead conversion by vertical</h2><div className="space-y-2">{leadsByVertical.map(s=><div key={s.vertical} className="flex justify-between text-sm border-b py-2"><span>{s.vertical}</span><span className="font-medium">{s._count._all}</span></div>)}</div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-1">Meta / source lead quality</h2><p className="text-xs text-slate-500 mb-3">Which source brings leads and how many convert (real DB).</p><div className="overflow-x-auto"><table className="table"><thead><tr><th>Source</th><th>Total</th><th>New</th><th>Contacted</th><th>Converted/Won</th><th>Lost</th><th>Conv. rate</th></tr></thead><tbody>{sourceRows.map((r:any)=><tr key={r.name}><td className="font-medium">{r.name}</td><td>{r.total}</td><td>{r.new}</td><td>{r.contacted}</td><td>{r.converted+r.won}</td><td>{r.lost}</td><td>{r.convRate}%</td></tr>)}{sourceRows.length===0 && <tr><td colSpan={7} className="py-4 text-slate-500">No leads yet.</td></tr>}</tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-1">Campaign performance (Meta ads / campaigns)</h2><p className="text-xs text-slate-500 mb-3">Lead quality by campaign (real DB). Use this to judge ad/lead quality.</p><div className="overflow-x-auto"><table className="table"><thead><tr><th>Campaign</th><th>Total</th><th>New</th><th>Contacted</th><th>Converted/Won</th><th>Lost</th><th>Conv. rate</th></tr></thead><tbody>{campaignRows.map((r:any)=><tr key={r.name}><td className="font-medium">{r.name}</td><td>{r.total}</td><td>{r.new}</td><td>{r.contacted}</td><td>{r.converted+r.won}</td><td>{r.lost}</td><td>{r.convRate}%</td></tr>)}{campaignRows.length===0 && <tr><td colSpan={7} className="py-4 text-slate-500">No campaign leads yet.</td></tr>}</tbody></table></div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Pending applications / cases by vertical</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Vertical</th><th>Status</th><th>Count</th></tr></thead><tbody>{casesByVertical.map((c,i)=><tr key={i}><td>{c.vertical}</td><td>{c.status}</td><td>{c._count._all}</td></tr>)}{casesByVertical.length===0 && <tr><td colSpan={3} className="py-4 text-slate-500">No cases.</td></tr>}</tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Collections / finance</h2><div className="space-y-2 text-sm"><div className="flex justify-between border-b py-2"><span>Total charged</span><span>Rs {totalCharged.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Received</span><span>Rs {received.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Refunded</span><span>Rs {refundedAmt.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Outstanding</span><span>Rs {outstanding.toLocaleString('en-IN')}</span></div><div className="flex justify-between border-b py-2"><span>Overdue tasks</span><span>{tasksOverdue}</span></div></div></div>
    </div>

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className="card p-5"><h2 className="font-semibold mb-3">Counsellor / employee productivity</h2><div className="overflow-x-auto"><table className="table"><thead><tr><th>Name</th><th>Roles</th><th>Leads</th><th>Cases</th><th>Interactions</th></tr></thead><tbody>{counsellorStats.map(u=><tr key={u.id}><td>{u.name}</td><td className="text-xs">{u.roles.map(r=>r.role.name).join(', ')}</td><td>{u._count.ownedLeads}</td><td>{u._count.ownedCases}</td><td>{u._count.interactions}</td></tr>)}</tbody></table></div></div>
      <div className="card p-5"><h2 className="font-semibold mb-3">Attendance & employee activity</h2><div className="space-y-2 text-sm mb-4"><div className="flex justify-between border-b py-2"><span>Active employees</span><span>{employees}</span></div>{attendance.map(a=><div key={a.status} className="flex justify-between border-b py-2"><span>{a.status}</span><span>{a._count._all}</span></div>)}{attendance.length===0 && <div className="text-slate-500">No attendance records yet.</div>}</div></div>
    </div>

    <div className="card p-5"><h2 className="font-semibold mb-1">Telecaller / calling activity (today)</h2><p className="text-xs text-slate-500 mb-3">From official-phone call sync (no call recording). Today total calls: {todayCalls}.</p><div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>Role/Dept</th><th>Calls</th><th>Connected</th><th>Missed</th><th>Talk time</th></tr></thead><tbody>{callRows.map((r:any)=><tr key={r.name}><td>{r.name}</td><td className="text-xs">{r.role}</td><td>{r.calls}</td><td>{r.connected}</td><td>{r.missed}</td><td>{Math.floor(r.duration/60)}m {r.duration%60}s</td></tr>)}{callRows.length===0 && <tr><td colSpan={6} className="py-4 text-slate-500">No call logs synced today.</td></tr>}</tbody></table></div></div>
  </div>;
}
