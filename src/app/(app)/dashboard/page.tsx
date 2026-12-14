import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export const dynamic = 'force-dynamic';

async function getStats() {
  const now = new Date();
  const [leads, openCases, enrollments, employees, pendingFollowUps, payments, byVertical, recentLeads, overdueTasks, overdueLeads] = await Promise.all([
    prisma.lead.count({ where: { deletedAt: null } }),
    prisma.caseRecord.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, deletedAt: null } }),
    prisma.enrollment.count({ where: { status: { in: ['ENROLLED', 'ACTIVE'] } } }),
    prisma.employee.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.task.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, dueAt: { lte: now } } }),
    prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'RECEIVED' } }),
    prisma.lead.groupBy({ by: ['vertical'], _count: { _all: true }, where: { deletedAt: null } }),
    prisma.lead.findMany({ where: { deletedAt: null }, include: { person: true, owner: true }, orderBy: { createdAt: 'desc' }, take: 8 }),
    prisma.task.findMany({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, dueAt: { lte: now } }, include: { assignee: true, lead: { include: { person: true } }, case: true }, orderBy: { dueAt: 'asc' }, take: 10 }),
    prisma.lead.findMany({ where: { deletedAt: null, nextFollowUpAt: { lte: now }, status: { in: ['NEW','CONTACTED','QUALIFIED'] } }, include: { person: true, owner: true }, orderBy: { nextFollowUpAt: 'asc' }, take: 10 }),
  ]);
  return { leads, openCases, enrollments, employees, pendingFollowUps, collections: Number(payments._sum.amount || 0), byVertical, recentLeads, overdueTasks, overdueLeads };
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const stats = await getStats();
  const cards = [
    { label: 'Total Leads', value: String(stats.leads), note: 'All active records' },
    { label: 'Open Cases', value: String(stats.openCases), note: 'In progress' },
    { label: 'Active Enrollments', value: String(stats.enrollments), note: 'Academy / students' },
    { label: 'Active Employees', value: String(stats.employees), note: 'Current workforce' },
    { label: 'Overdue Tasks', value: String(stats.pendingFollowUps), note: 'Needs action' },
    { label: 'Collections', value: `Rs ${stats.collections.toLocaleString('en-IN')}`, note: 'Received payments' },
  ];
  return (
    <div className="space-y-6 perspective">
      <div className="relative overflow-hidden rounded-md border-2 border-[#7a1f2d] bg-[#f7f6ef] p-5 md:p-6">
        <div className="absolute -right-6 -top-6 w-40 h-40 rounded-full border-2 border-[#7a1f2d]/15 pointer-events-none" />
        <div className="absolute -right-2 -top-2 w-32 h-32 rounded-full border-2 border-[#7a1f2d]/10 pointer-events-none" />
        <div className="relative flex items-end justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#5f6a5a] mb-2">Live record / {new Date().toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' })}</div>
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-[#171714]" style={{fontFamily:"Georgia, 'Times New Roman', serif"}}>Operations overview</h1>
            <p className="text-sm text-[#5a5f55] mt-2 max-w-2xl">Welcome back, <span className="font-semibold text-[#171714]">{session?.user?.name}</span>. Real-time snapshot from the database.</p>
          </div>
          <div className="border-2 border-[#7a1f2d] rounded-md px-4 py-3 rotate-[-3deg] bg-white/60">
            <div className="text-[9px] font-mono tracking-[0.18em] text-[#7a1f2d] uppercase">Dreamz Power</div>
            <div className="text-lg font-black text-[#7a1f2d] leading-none mt-1" style={{fontFamily:"Georgia, 'Times New Roman', serif"}}>CLEARED</div>
            <div className="text-[9px] font-mono text-[#5f6a5a] mt-1">ROHTAK HQ</div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4 perspective">
        {cards.map((c, i) => (
          <div key={c.label} className={`card tilt-card shine p-5 ${i === 0 ? 'bg-[#141414] text-white border-[#141414] glow-lime' : ''}`} style={{animationDelay: `${i*60}ms`}}>
            <div className={`text-[11px] uppercase tracking-[0.14em] ${i===0 ? 'text-[#b8f02a]' : 'text-slate-500'}`}>{c.label}</div>
            <div className={`text-3xl font-bold mt-3 tracking-tight ${i===0 ? 'text-white' : 'text-[#141414]'}`}>{c.value}</div>
            <div className={`text-xs mt-2 ${i===0 ? 'text-[#c8d0bf]' : 'text-slate-500'}`}>{c.note}</div>
          </div>
        ))}
      </div>

      <div className="card p-5 md:p-6 overflow-hidden relative">
        <div className="absolute right-0 top-0 h-full w-1/3 bg-gradient-to-l from-[#b8f02a]/10 to-transparent pointer-events-none" />
        <div className="flex items-center justify-between mb-5">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">3D pipeline view</div>
            <h2 className="font-semibold text-xl tracking-tight">Vertical command board</h2>
          </div>
          <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Live counts</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 perspective">
          {stats.byVertical.map((v, i) => (
            <a key={v.vertical} href={v.vertical==='IMMIGRATION'?'/immigration':v.vertical==='ACADEMY'?'/academy':v.vertical==='MBBS'?'/mbbs':v.vertical==='EDUCATION'?'/education':v.vertical==='FOUNDATION'?'/foundation':'/infra'} className="tilt-card shine rounded-2xl border border-[#dde1d7] bg-white p-4 block" style={{transform: `translateZ(0px)`, animationDelay: `${i*70}ms`}}>
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">{v.vertical}</div>
              <div className="mt-4 text-4xl font-bold tracking-tight text-[#141414]">{v._count._all}</div>
              <div className="mt-3 h-1.5 rounded-full bg-[#eef1e8] overflow-hidden"><div className="h-full bg-[#b8f02a]" style={{width: `${Math.max(12, Math.round((v._count._all / Math.max(1,...stats.byVertical.map(x=>x._count._all))) * 100))}%`}} /></div>
              <div className="mt-3 text-xs text-slate-500">Open workspace →</div>
            </a>
          ))}
          {stats.byVertical.length === 0 && <div className="text-sm text-slate-500">No vertical data yet.</div>}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 perspective">
        <div className="card tilt-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg tracking-tight">Overdue follow-ups</h2>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Leads</span>
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Lead</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>
            {stats.overdueLeads.map((l) => (<tr key={l.id}><td><a className="text-[#141414] underline decoration-[#b8f02a] decoration-2 hover:bg-[#f7fee7]" href={`/leads/${l.id}`}>{l.person.firstName} {l.person.lastName || ''}</a></td><td>{l.owner?.name || '-'}</td><td className="text-slate-600">{l.nextFollowUpAt ? new Date(l.nextFollowUpAt).toLocaleString() : '-'}</td><td><span className="px-2 py-1 rounded-full bg-[#f3f5ef] border border-[#dde1d7] text-[11px]">{l.status}</span></td></tr>))}
            {stats.overdueLeads.length === 0 && <tr><td colSpan={4} className="text-slate-500 py-6">No overdue follow-ups.</td></tr>}
          </tbody></table></div>
        </div>
        <div className="card tilt-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg tracking-tight">Overdue tasks</h2>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Action queue</span>
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Task</th><th>Assignee</th><th>Due</th><th>Context</th></tr></thead><tbody>
            {stats.overdueTasks.map((t) => (<tr key={t.id}><td className="font-medium">{t.title}</td><td>{t.assignee?.name || '-'}</td><td className="text-slate-600">{t.dueAt ? new Date(t.dueAt).toLocaleString() : '-'}</td><td>{t.lead ? <a className="text-[#141414] underline decoration-[#b8f02a] decoration-2 hover:bg-[#f7fee7]" href={`/leads/${t.lead.id}`}>{t.lead.person.firstName}</a> : t.case ? <a className="text-[#141414] underline decoration-[#b8f02a] decoration-2 hover:bg-[#f7fee7]" href={`/cases/${t.case.id}`}>Case</a> : '-'}</td></tr>))}
            {stats.overdueTasks.length === 0 && <tr><td colSpan={4} className="text-slate-500 py-6">No overdue tasks.</td></tr>}
          </tbody></table></div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 perspective">
        <div className="card tilt-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg tracking-tight">Leads by vertical</h2>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Distribution</span>
          </div>
          <div className="space-y-3">
            {stats.byVertical.length === 0 && <div className="text-sm text-slate-500">No leads yet.</div>}
            {stats.byVertical.map((v) => {
              const max = Math.max(1, ...stats.byVertical.map(x=>x._count._all));
              const pct = Math.round((v._count._all / max) * 100);
              return (
                <div key={v.vertical} className="space-y-1">
                  <div className="flex items-center justify-between text-sm"><span className="font-medium">{v.vertical}</span><span className="font-mono text-slate-600">{v._count._all}</span></div>
                  <div className="h-2 rounded-full bg-[#eef1e8] overflow-hidden"><div className="h-full rounded-full bg-[#141414]" style={{width: `${pct}%`}} /></div>
                </div>
              );
            })}
          </div>
        </div>
        <div className="card tilt-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg tracking-tight">Recent leads</h2>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Latest</span>
          </div>
          <div className="overflow-x-auto">
            <table className="table">
              <thead><tr><th>Name</th><th>Vertical</th><th>Status</th><th>Owner</th></tr></thead>
              <tbody>
                {stats.recentLeads.map((l) => (
                  <tr key={l.id}><td><a className="text-[#141414] underline decoration-[#b8f02a] decoration-2 hover:bg-[#f7fee7]" href={`/leads/${l.id}`}>{l.person.firstName} {l.person.lastName || ''}</a></td><td>{l.vertical}</td><td><span className="px-2 py-1 rounded-full bg-[#f3f5ef] border border-[#dde1d7] text-[11px]">{l.status}</span></td><td>{l.owner?.name || '-'}</td></tr>
                ))}
                {stats.recentLeads.length === 0 && <tr><td colSpan={4} className="text-slate-500 py-6">No leads yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
