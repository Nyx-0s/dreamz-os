import Link from 'next/link';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  hasPermission, isManagerRole, isFinanceApprover, isHrAdmin, isTeamLeader,
  crmScopeWhere, leadScopeWhere, scopedEmployeeIds, type SessionUser,
} from '@/lib/rbac';
import { resolveView, VIEW_TITLES, isLeadershipView, type DashboardView } from '@/lib/dashboard-view';
import { LeadershipTaskForm, type TaskAssignee, type TaskTarget } from '@/components/admin/leadership-task-form';
import { UserAdmin } from '@/components/admin/user-admin';
import { SelfAttendance } from '@/components/self-attendance';
import { TeamAttendanceNow } from '@/components/team-attendance-now';
import { getPaidLeaveSummary } from '@/lib/leave-policy';

export const dynamic = 'force-dynamic';

type Card = { label: string; value: string; note: string; href?: string; accent?: boolean };

function startOfTodayIST() {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const istStart = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0));
  return new Date(istStart.getTime() - istOffsetMs);
}
function inr(n: number) { return `₹${Number(n || 0).toLocaleString('en-IN')}`; }
function fmtDur(sec: number) { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const s = sec % 60; return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${s}s` : `${s}s`; }
function fmtDate(d: Date | null | undefined) { return d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'; }


async function loadView(user: SessionUser, view: DashboardView) {
  const now = new Date();
  const dayStart = startOfTodayIST();
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000 - 1);
  const leadership = isLeadershipView(view);
  const orgWide = isManagerRole(user);
  const scope = orgWide ? {} : await crmScopeWhere(user);
  // Leads use the lead scope (sheet leads are visible only to their individual grantees); cases keep the CRM scope.
  const leadScope = await leadScopeWhere(user);
  const leadWhere: any = { AND: [{ deletedAt: null }, leadScope] };
  const taskScope = orgWide ? {} : { OR: [{ assigneeId: user.id }, { createdById: user.id }] };
  const canCalls = orgWide || hasPermission(user, 'calls.*') || hasPermission(user, 'calls.read') || isHrAdmin(user);
  const canFinance = isFinanceApprover(user) || view === 'finance';
  const hrIds = (view === 'hr' || leadership) ? null : await scopedEmployeeIds(user).catch(() => [] as string[]);
  const selfEmp = view === 'staff' ? await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } }) : null;

  const [leads, openCases, overdueTasks, todayFollowUps, overdueLeads, byVertical, recentLeads, pendingLeaves, pendingRefunds, refundSum, todayCalls, todayCallLogs] = await Promise.all([
    prisma.lead.count({ where: leadWhere }),
    prisma.caseRecord.count({ where: { AND: [{ status: { in: ['OPEN', 'IN_PROGRESS'] }, deletedAt: null }, scope] } }),
    prisma.task.count({ where: { AND: [{ status: { in: ['OPEN', 'IN_PROGRESS'] }, dueAt: { lte: now } }, taskScope] } }),
    prisma.lead.count({ where: { AND: [leadWhere, { nextFollowUpAt: { gte: dayStart, lte: dayEnd }, status: { in: ['NEW', 'CONTACTED', 'QUALIFIED'] } }] } }),
    prisma.lead.findMany({ where: { AND: [leadWhere, { nextFollowUpAt: { lte: now }, status: { in: ['NEW', 'CONTACTED', 'QUALIFIED'] } }] }, include: { person: true, owner: true }, orderBy: { nextFollowUpAt: 'asc' }, take: 8 }),
    prisma.lead.groupBy({ by: ['vertical'], _count: { _all: true }, where: leadWhere }),
    prisma.lead.findMany({ where: leadWhere, include: { person: true, owner: true }, orderBy: { createdAt: 'desc' }, take: 6 }),
    prisma.leaveRequest.count({ where: { status: 'PENDING', ...(hrIds === null ? {} : { employeeId: { in: hrIds } }) } }),
    prisma.payment.count({ where: { status: 'PENDING', reference: { startsWith: 'REFUND_REQ:' } } }).catch(() => 0),
    prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'PENDING', reference: { startsWith: 'REFUND_REQ:' } } }).catch(() => ({ _sum: { amount: 0 } })),
    canCalls ? prisma.callLog.aggregate({ where: { startedAt: { gte: dayStart, lte: dayEnd }, ...(selfEmp ? { employeeId: selfEmp.id } : {}) }, _count: { _all: true }, _sum: { durationSeconds: true } }).catch(() => ({ _count: { _all: 0 }, _sum: { durationSeconds: 0 } })) : Promise.resolve({ _count: { _all: 0 }, _sum: { durationSeconds: 0 } }),
    canCalls ? prisma.callLog.findMany({ where: { startedAt: { gte: dayStart, lte: dayEnd }, ...(selfEmp ? { employeeId: selfEmp.id } : {}) }, select: { employeeId: true, durationSeconds: true, direction: true, status: true, phoneNumber: true, employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true, department: true, designation: true } } } }).catch(() => []) : Promise.resolve([]),
  ]);

  const callByEmp = new Map<string, any>();
  for (const l of todayCallLogs as any[]) {
    if (!callByEmp.has(l.employeeId)) callByEmp.set(l.employeeId, { employee: l.employee, calls: 0, durationSeconds: 0, missed: 0, connected: 0, unique: new Set<string>() });
    const r = callByEmp.get(l.employeeId);
    r.calls += 1; r.durationSeconds += l.durationSeconds || 0;
    if (l.direction === 'MISSED' || l.status === 'MISSED') r.missed += 1;
    if (l.status === 'CONNECTED' || (l.durationSeconds || 0) > 0) r.connected += 1;
    if (l.phoneNumber) r.unique.add(l.phoneNumber);
  }
  const callsByEmployee = Array.from(callByEmp.values()).map((r: any) => ({ ...r, unique: r.unique.size })).sort((a: any, b: any) => b.calls - a.calls || b.durationSeconds - a.durationSeconds).slice(0, 10);

  const cards: Card[] = [];
  let finance: any = null; let hr: any = null; let self: any = null; let adminConsole: any = null; let assignment: { assignees: TaskAssignee[]; leads: TaskTarget[]; cases: TaskTarget[] } | null = null;

  if (view === 'finance' || leadership) {
    const [byStatus, chargeList, recentPayments, receivables] = await Promise.all([
      prisma.payment.groupBy({ by: ['status'], _sum: { amount: true }, _count: { _all: true } }),
      prisma.charge.findMany({ include: { allocations: { include: { payment: true } } }, orderBy: { createdAt: 'desc' }, take: 200 }),
      prisma.payment.findMany({ orderBy: { createdAt: 'desc' }, take: 6 }),
      prisma.charge.findMany({ where: { status: { in: ['PENDING', 'PARTIAL'] } }, include: { allocations: { include: { payment: true } } }, orderBy: { dueDate: 'asc' }, take: 6 }),
    ]);
    const sum = (s: string) => Number((byStatus as any[]).find((x) => x.status === s)?._sum?.amount || 0);
    const count = (s: string) => Number((byStatus as any[]).find((x) => x.status === s)?._count?._all || 0);
    const outstanding = chargeList.reduce((t: number, c: any) => { const paid = c.allocations.filter((a: any) => a.payment.status === 'RECEIVED').reduce((a: number, x: any) => a + Number(x.amount), 0); return t + Math.max(0, Number(c.amount) - paid); }, 0);
    finance = {
      received: sum('RECEIVED'), refunded: sum('REFUNDED'), pending: sum('PENDING'), pendingCount: count('PENDING'), outstanding,
      recentPayments, receivables: receivables.map((c: any) => { const paid = c.allocations.filter((a: any) => a.payment.status === 'RECEIVED').reduce((a: number, x: any) => a + Number(x.amount), 0); return { id: c.id, description: c.description, amount: Number(c.amount), outstanding: Math.max(0, Number(c.amount) - paid), dueDate: c.dueDate, status: c.status }; }),
    };
  }
  if (view === 'hr' || leadership) {
    const [employees, byDept, attendanceToday, pendingLeaveList, runs, activePolicies] = await Promise.all([
      prisma.employee.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
      prisma.employee.groupBy({ by: ['department'], _count: { _all: true }, where: { deletedAt: null, status: 'ACTIVE' } }),
      prisma.attendanceRecord.groupBy({ by: ['status'], _count: { _all: true }, where: { date: { gte: dayStart, lte: dayEnd } } }),
      prisma.leaveRequest.findMany({ where: { status: 'PENDING' }, include: { employee: { select: { id: true, firstName: true, lastName: true, department: true } } }, orderBy: { createdAt: 'asc' }, take: 6 }),
      prisma.payrollRun.findMany({ orderBy: { createdAt: 'desc' }, take: 4, include: { _count: { select: { items: true } } } }),
      prisma.policy.count({ where: { isActive: true } }),
    ]);
    hr = { employees, byDept, attendanceToday, pendingLeaveList, runs, activePolicies };
  }
  if (view === 'staff' && selfEmp) {
    const year = new Date().getFullYear();
    const [todayAtt, approvedLeaves, openLeaves, payslips, myTasks] = await Promise.all([
      prisma.attendanceRecord.findFirst({ where: { employeeId: selfEmp.id, date: { gte: dayStart, lte: dayEnd } } }),
      prisma.leaveRequest.findMany({ where: { employeeId: selfEmp.id, status: 'APPROVED', startDate: { gte: new Date(`${year}-01-01`), lt: new Date(`${year + 1}-01-01`) } } }),
      prisma.leaveRequest.count({ where: { employeeId: selfEmp.id, status: 'PENDING' } }),
      prisma.payrollItem.findMany({ where: { employeeId: selfEmp.id }, include: { payrollRun: true }, orderBy: { id: 'desc' }, take: 3 }),
      prisma.task.findMany({ where: { OR: [{ assigneeId: user.id }, { createdById: user.id }], status: { in: ['OPEN', 'IN_PROGRESS'] } }, orderBy: { dueAt: 'asc' }, take: 6 }),
    ]);
    const paidLeave = await getPaidLeaveSummary(selfEmp.id, year);
    self = { todayAtt, openLeaves, payslips, myTasks, paidAllowance: paidLeave.allowance, paidUsed: paidLeave.usedDays, paidLeave };
  }

  // Super Admin command centre: real counts for the owner's extra controls (users, permissions, audit).
  if (view === 'admin') {
    const [totalUsers, tempPasswords, auditToday, permissionCount, recentAudit] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
      prisma.user.count({ where: { deletedAt: null, mustChangePassword: true } }),
      prisma.auditLog.count({ where: { createdAt: { gte: dayStart } } }).catch(() => 0),
      prisma.permission.count(),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, action: true, entityType: true, summary: true, createdAt: true } }).catch(() => []),
    ]);
    adminConsole = { activeUsers: totalUsers, tempPasswords, auditToday, permissionCount, recentAudit };
  }

  // Org-wide task assignment for MD/CEO leadership and the Super Admin command centre.
  if (leadership) {
    const [people, leadTargets, caseTargets] = await Promise.all([
      prisma.user.findMany({
        where: { deletedAt: null, status: 'ACTIVE' },
        select: { id: true, name: true, roles: { include: { role: { select: { name: true } } } }, employee: { select: { department: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.lead.findMany({ where: { AND: [{ deletedAt: null }, leadScope] }, select: { id: true, vertical: true, person: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: 'desc' }, take: 40 }),
      prisma.caseRecord.findMany({ where: { deletedAt: null }, select: { id: true, title: true, status: true }, orderBy: { updatedAt: 'desc' }, take: 40 }),
    ]);
    assignment = {
      assignees: people.map((p) => ({ id: p.id, name: p.name, role: p.roles.map((r) => r.role.name).join(' / ') || 'User', department: p.employee?.department || null })),
      leads: leadTargets.map((l) => ({ id: l.id, label: `${l.person.firstName} ${l.person.lastName || ''}`.trim() + ` — ${l.vertical}` })),
      cases: caseTargets.map((c) => ({ id: c.id, label: `${c.title} — ${c.status}` })),
    };
  }

  // Role-specific KPI cards — only permitted data ever appears here.
  if (view === 'finance') {
    cards.push(
      { label: 'Net collected', value: inr(finance.received - finance.refunded), note: `Received ${inr(finance.received)} · Refunded ${inr(finance.refunded)}`, accent: true, href: '/finance' },
      { label: 'Outstanding', value: inr(finance.outstanding), note: 'Unpaid charge balance', href: '/finance' },
      { label: 'Awaiting approval', value: String((pendingRefunds || 0) + finance.pendingCount), note: `${pendingRefunds || 0} refund · ${finance.pendingCount} payment verification`, href: '/finance' },
      { label: 'Refund requests (value)', value: inr(Number(refundSum._sum.amount || 0)), note: 'Pending MD/CEO decision', href: '/finance' },
    );
  } else if (view === 'hr') {
    cards.push(
      { label: 'Active employees', value: String(hr.employees), note: 'Current workforce', href: '/hrms', accent: true },
      { label: 'Pending leave approvals', value: String(pendingLeaves), note: 'Awaiting HR/manager decision', href: '/hrms' },
      { label: 'Present today', value: String((hr.attendanceToday as any[]).filter((a) => ['PRESENT', 'LATE', 'HALF_DAY'].includes(a.status)).reduce((s, a) => s + a._count._all, 0)), note: 'Marked attendance (IST day)', href: '/hrms' },
      { label: 'Payroll run in draft', value: String((hr.runs as any[]).filter((r) => r.status === 'DRAFT').length), note: 'Needs MD/CEO approval to process', href: '/hrms' },
    );
  } else {
    cards.push(
      { label: view === 'staff' ? 'My leads' : view === 'team' ? 'Team leads' : 'Total leads', value: String(leads), note: 'Active CRM records', href: '/leads', accent: true },
      { label: 'Open cases', value: String(openCases), note: 'In progress', href: '/pipelines' },
      { label: 'Overdue tasks', value: String(overdueTasks), note: 'Needs action', href: '/my-workspace' },
      { label: "Today's follow-ups", value: String(todayFollowUps), note: 'Due today (IST)', href: '/leads' },
    );
    if (leadership || view === 'operations') {
      cards.push(
        { label: 'Active employees', value: String(hr?.employees ?? 0), note: 'Current workforce', href: '/hrms' },
        { label: 'Pending approvals', value: String((pendingLeaves || 0) + (pendingRefunds || 0)), note: `${pendingLeaves || 0} leave · ${pendingRefunds || 0} refunds`, href: '/hrms' },
        { label: 'Calls today', value: String(todayCalls._count._all || 0), note: fmtDur(Number(todayCalls._sum.durationSeconds || 0)) + ' talk time', href: '/calls' },
      );
      if (leadership && finance) cards.push({ label: 'Collections', value: inr(finance.received), note: `Outstanding ${inr(finance.outstanding)}`, href: '/finance' });
    } else if (view === 'staff' || view === 'team') {
      cards.push({ label: 'Calls today', value: String(todayCalls._count._all || 0), note: fmtDur(Number(todayCalls._sum.durationSeconds || 0)) + ' talk time', href: '/calls' });
      if (view === 'team') cards.push({ label: 'Team leave requests', value: String(pendingLeaves || 0), note: 'Pending decision', href: '/hrms' });
    }
  }

  return { cards, finance, hr, self, adminConsole, assignment, leads, openCases, overdueTasks, overdueLeads, byVertical, recentLeads, callsByEmployee, callsToday: todayCalls._count._all || 0, callDurationToday: Number(todayCalls._sum.durationSeconds || 0), pendingLeaves, pendingRefunds, todayFollowUps };
}

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user as unknown as SessionUser;
  const view = resolveView(user);
  const data = await loadView(user, view);
  const t = VIEW_TITLES[view];
  const roleLine = (user.roles || []).join(' / ') || 'User';
  const showCrm = view !== 'finance' && view !== 'hr';
  const maxVertical = Math.max(1, ...data.byVertical.map((x: any) => x._count._all));

  return (
    <div className="space-y-6 perspective">
      <div className="relative overflow-hidden rounded-md border-2 border-[#7a1f2d] bg-[#f7f6ef] p-5 md:p-6">
        <div className="absolute -right-6 -top-6 w-40 h-40 rounded-full border-2 border-[#7a1f2d]/15 pointer-events-none" />
        <div className="relative flex items-end justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#5f6a5a] mb-2">Live record / {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-[#171714]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>{t.title}</h1>
            <p className="text-sm text-[#5a5f55] mt-2 max-w-2xl">Welcome back, <span className="font-semibold text-[#171714]">{session?.user?.name}</span> <span className="badge badge-muted ml-1">{roleLine}</span><br className="hidden sm:block" />{t.sub}</p>
          </div>
          <div className="border-2 border-[#7a1f2d] rounded-md px-4 py-3 rotate-[-3deg] bg-white/60 shrink-0">
            <div className="text-[9px] font-mono tracking-[0.18em] text-[#7a1f2d] uppercase">Dreamz Power</div>
            <div className="text-lg font-black text-[#7a1f2d] leading-none mt-1" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>ROHTAK</div>
            <div className="text-[9px] font-mono text-[#5f6a5a] mt-1">OFFICIAL VIEW</div>
          </div>
        </div>
      </div>

      {/* Attendance quick actions - visible to every user on login */}
      <div className="flex justify-end">
        <div className="w-full xl:max-w-[980px]">
          <SelfAttendance compact />
          <div className="mt-4">
            <TeamAttendanceNow />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 perspective">
        {data.cards.map((c, i) => (
          <Link key={c.label} href={c.href || '#'} className={`card tilt-card shine p-4 sm:p-5 block min-w-0 ${c.accent ? 'bg-[#141414] text-white border-[#141414] glow-lime' : ''}`} style={{ animationDelay: `${i * 60}ms` }}>
            <div className={`text-[10px] sm:text-[11px] uppercase tracking-[0.14em] ${c.accent ? 'text-[#b8f02a]' : 'text-slate-500'}`}>{c.label}</div>
            <div className={`text-xl sm:text-3xl font-bold mt-2 sm:mt-3 tracking-tight break-words ${c.accent ? 'text-white' : 'text-[#141414]'}`}>{c.value}</div>
            <div className={`text-[11px] sm:text-xs mt-1.5 sm:mt-2 ${c.accent ? 'text-[#c8d0bf]' : 'text-slate-500'}`}>{c.note}</div>
          </Link>
        ))}
      </div>

      {/* ---------- Super Admin console (owner only, above MD/CEO) ---------- */}
      {view === 'admin' && data.adminConsole && (
        <div className="card p-5 md:p-6 border-2 border-[#7a1f2d]/40 bg-[#fbfaf4]">
          <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#7a1f2d] mb-1">Super Admin · owner access</div>
              <h2 className="font-semibold text-xl tracking-tight">You see everything MD and CEO see — and control above them</h2>
              <p className="text-sm text-slate-600 mt-1 max-w-3xl">Every section in the passport index is open to you, including the MD/CEO leadership view on this page. Only Super Admin can grant <span className="font-mono text-xs">admin.*</span> or <span className="font-mono text-xs">*</span> to anyone, assign the Super Admin role, or edit a Super Admin account.</p>
            </div>
            <Link href="#god-mode" className="btn-primary text-sm">Add / manage users ↓</Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Link href="#god-mode" className="rounded-xl border border-[#dde1d7] bg-white p-4 block">
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Active accounts</div>
              <div className="text-2xl font-bold mt-2 text-[#171714]">{data.adminConsole.activeUsers}</div>
              <div className="text-xs text-slate-500 mt-1">Add people, set roles &amp; extra permissions →</div>
            </Link>
            <Link href="#god-mode" className="rounded-xl border border-[#dde1d7] bg-white p-4 block">
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Temporary passwords</div>
              <div className="text-2xl font-bold mt-2 text-[#171714]">{data.adminConsole.tempPasswords}</div>
              <div className="text-xs text-slate-500 mt-1">Accounts that must set their own password</div>
            </Link>
            <Link href="/audit" className="rounded-xl border border-[#dde1d7] bg-white p-4 block">
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Audit events today</div>
              <div className="text-2xl font-bold mt-2 text-[#171714]">{data.adminConsole.auditToday}</div>
              <div className="text-xs text-slate-500 mt-1">Every user, role and permission change is recorded →</div>
            </Link>
            <div className="rounded-xl border border-[#dde1d7] bg-white p-4">
              <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Permissions available</div>
              <div className="text-2xl font-bold mt-2 text-[#171714]">{data.adminConsole.permissionCount}</div>
              <div className="text-xs text-slate-500 mt-1">Grantable per person on top of their role</div>
            </div>
          </div>
          {(data.adminConsole.recentAudit || []).length > 0 && (
            <div className="mt-4">
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-2">Latest recorded changes</div>
              <ul className="text-xs text-slate-600 space-y-1">
                {(data.adminConsole.recentAudit as any[]).map((a) => (
                  <li key={a.id} className="flex gap-2 flex-wrap"><span className="font-mono text-[#7a1f2d]">{a.action}</span><span className="break-all">{a.summary || a.entityType}</span><span className="text-slate-400">{fmtDate(a.createdAt)}</span></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* ---------- Super Admin "god mode": full user & permission management, right on the dashboard ---------- */}
      {view === 'admin' && (
        <section id="god-mode" className="scroll-mt-24 space-y-4 rounded-2xl border-2 border-[#7a1f2d] bg-[#fbfaf4] p-4 md:p-6">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#7a1f2d] mb-1">God mode · owner only</div>
              <h2 className="font-semibold text-xl tracking-tight">Add people, manage users, roles &amp; permissions</h2>
              <p className="text-sm text-slate-600 mt-1 max-w-3xl">The complete Users &amp; access manager, here on your dashboard. Create an account (its email is derived from the person’s name, e.g. <span className="font-mono text-xs">firstname.lastname@dreams.local</span>; a one-time temporary password is shown after saving), edit anyone’s name, role, department, designation, status and extra permissions, reset passwords, and review what every role grants. Every change is checked on the server and recorded in the audit log.</p>
            </div>
            <Link href="/settings" className="btn-secondary text-sm">Open in Settings</Link>
          </div>
          <UserAdmin currentUserId={user.id} superAdmin />
        </section>
      )}

      {/* ---------- Org-wide task assignment (Super Admin, MD, CEO) ---------- */}
      {isLeadershipView(view) && data.assignment && (
        <LeadershipTaskForm assignees={data.assignment.assignees} leads={data.assignment.leads} cases={data.assignment.cases} />
      )}

      {/* ---------- Finance desk ---------- */}
      {(view === 'finance' || isLeadershipView(view)) && data.finance && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 perspective">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-2">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Approval queue</div>
                <h2 className="font-semibold text-lg tracking-tight">Payments awaiting verification</h2>
              </div>
              <Link href="/finance" className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7a1f2d] underline">Open finance</Link>
            </div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Date</th><th>Reference</th><th>Mode</th><th className="text-right">Amount</th></tr></thead><tbody>
              {(data.finance.recentPayments as any[]).filter((p) => p.status === 'PENDING').slice(0, 6).map((p) => (
                <tr key={p.id}><td className="whitespace-nowrap">{new Date(p.createdAt).toLocaleDateString('en-IN')}</td><td className="break-all">{p.reference || '-'}</td><td>{p.mode}</td><td className="text-right font-medium">{inr(Number(p.amount))}</td></tr>
              ))}
              {(data.finance.recentPayments as any[]).filter((p) => p.status === 'PENDING').length === 0 && <tr><td colSpan={4} className="text-slate-500 py-6">Nothing pending verification.</td></tr>}
            </tbody></table></div>
            <p className="text-[11px] text-slate-500 mt-3">Owner policy: payments are verified and refunds approved by MD or CEO only. Finance desk records and requests.</p>
          </div>
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-2">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Receivables</div>
                <h2 className="font-semibold text-lg tracking-tight">Top outstanding charges</h2>
              </div>
              <a href="/api/finance/exports/charges" className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7a1f2d] underline">Export CSV</a>
            </div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Charge</th><th>Due</th><th className="text-right">Outstanding</th></tr></thead><tbody>
              {(data.finance.receivables as any[]).map((c) => (
                <tr key={c.id}><td className="min-w-[160px]">{c.description}<div className="text-[11px] text-slate-500">of {inr(c.amount)}</div></td><td className="whitespace-nowrap">{c.dueDate ? new Date(c.dueDate).toLocaleDateString('en-IN') : '-'}</td><td className="text-right font-medium">{inr(c.outstanding)}</td></tr>
              ))}
              {(data.finance.receivables as any[]).length === 0 && <tr><td colSpan={3} className="text-slate-500 py-6">No outstanding charges.</td></tr>}
            </tbody></table></div>
          </div>
        </div>
      )}

      {/* ---------- HR desk ---------- */}
      {(view === 'hr' || isLeadershipView(view)) && data.hr && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 perspective">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-2">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">People</div>
                <h2 className="font-semibold text-lg tracking-tight">Leave requests awaiting decision</h2>
              </div>
              <Link href="/hrms" className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7a1f2d] underline">Open HRMS</Link>
            </div>
            <div className="space-y-2">
              {(data.hr.pendingLeaveList as any[]).map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#e3e5dc] px-3 py-2.5 text-sm">
                  <div className="min-w-0"><div className="font-medium truncate">{l.employee?.firstName} {l.employee?.lastName || ''} <span className="badge badge-muted ml-1">{l.type}</span></div><div className="text-xs text-slate-500">{new Date(l.startDate).toLocaleDateString('en-IN')} → {new Date(l.endDate).toLocaleDateString('en-IN')} · {l.employee?.department || 'No dept'}</div></div>
                </div>
              ))}
              {(data.hr.pendingLeaveList as any[]).length === 0 && <div className="text-sm text-slate-500 py-4">No pending leave requests.</div>}
            </div>
          </div>
          <div className="card p-5">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Payroll</div>
            <h2 className="font-semibold text-lg tracking-tight mb-4">Recent payroll runs</h2>
            <div className="space-y-2">
              {(data.hr.runs as any[]).map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#e3e5dc] px-3 py-2.5 text-sm">
                  <div><div className="font-medium">{new Date(r.periodStart).toLocaleDateString('en-IN')} → {new Date(r.periodEnd).toLocaleDateString('en-IN')}</div><div className="text-xs text-slate-500">{r._count?.items ?? 0} payslip items</div></div>
                  <span className={`badge ${r.status === 'PAID' ? 'badge-success' : r.status === 'PROCESSED' ? 'badge-info' : 'badge-warn'}`}>{r.status}</span>
                </div>
              ))}
              {(data.hr.runs as any[]).length === 0 && <div className="text-sm text-slate-500 py-4">No payroll runs yet.</div>}
            </div>
            <p className="text-[11px] text-slate-500 mt-3">Payroll processing and salary payments need MD/CEO approval.</p>
          </div>
        </div>
      )}

      {/* ---------- My day (staff) ---------- */}
      {view === 'staff' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 perspective">
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4 gap-2">
              <div><div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Self-service</div><h2 className="font-semibold text-lg tracking-tight">Attendance &amp; leave</h2></div>
              <Link href="/my-workspace" className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7a1f2d] underline">Open my workspace</Link>
            </div>
            {data.self ? (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between border-b border-[#eceee6] pb-2"><span className="text-slate-500">Today&apos;s attendance</span><span>{data.self.todayAtt ? <span className="badge badge-success">{data.self.todayAtt.status}</span> : <span className="badge badge-muted">Not marked</span>}</span></div>
                <div className="flex justify-between border-b border-[#eceee6] pb-2"><span className="text-slate-500">Paid leave balance</span><span className="font-medium">{Math.max(0, data.self.paidAllowance - data.self.paidUsed)} of {data.self.paidAllowance} days <span className="text-xs text-slate-500">(incl. {data.self.paidLeave?.carryForward ?? 0} carried forward)</span></span></div>
                <div className="flex justify-between border-b border-[#eceee6] pb-2"><span className="text-slate-500">Pending leave requests</span><span>{data.self.openLeaves}</span></div>
                <div className="flex justify-between"><span className="text-slate-500">Latest payslip</span><span>{data.self.payslips[0] ? `${new Date(data.self.payslips[0].payrollRun.periodStart).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}` : '—'}</span></div>
              </div>
            ) : <p className="text-sm text-slate-500">No employee profile is linked to your account yet. Ask HR to link your employee record to see attendance and payslips here.</p>}
          </div>
          <div className="card p-5">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Action queue</div>
            <h2 className="font-semibold text-lg tracking-tight mb-4">My open tasks</h2>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Task</th><th>Priority</th><th>Due</th></tr></thead><tbody>
              {((data.self?.myTasks || []) as any[]).map((tk) => (
                <tr key={tk.id}><td className="font-medium">{tk.title}</td><td><span className={`badge ${tk.priority === 'HIGH' ? 'badge-danger' : 'badge-muted'}`}>{tk.priority || 'NORMAL'}</span></td><td className="whitespace-nowrap">{fmtDate(tk.dueAt)}</td></tr>
              ))}
              {((data.self?.myTasks || []) as any[]).length === 0 && <tr><td colSpan={3} className="text-slate-500 py-6">No open tasks. You&apos;re clear.</td></tr>}
            </tbody></table></div>
          </div>
        </div>
      )}

      {/* ---------- CRM scope (not for pure finance/HR desks) ---------- */}
      {(() => {
        const approvals = (data.pendingLeaves || 0) + (data.pendingRefunds || 0) + (view === 'finance' ? Number(data.finance?.pendingCount || 0) : 0);
        const actions: { label: string; href: string }[] = [];
        if (view === 'finance') { if ((data.pendingRefunds || 0) + Number(data.finance?.pendingCount || 0) > 0) actions.push({ label: 'Open finance', href: '/finance' }); }
        else if (view === 'hr') { if ((data.pendingLeaves || 0) > 0) actions.push({ label: 'Review leave requests', href: '/hrms' }); }
        else {
          if (data.overdueLeads.length > 0) actions.push({ label: 'Open CRM', href: '/leads' });
          if (data.overdueTasks > 0) actions.push({ label: 'My workspace', href: '/my-workspace' });
          if (approvals > 0 && view !== 'staff') actions.push({ label: 'Approvals', href: '/hrms' });
          if (isLeadershipView(view) && data.finance) actions.push({ label: 'Finance', href: '/finance' });
        }
        if (actions.length === 0) return null;
        return (
          <div className="card p-4 border-l-4 border-l-[#7a1f2d]">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Needs attention</div>
                <div className="text-sm text-[#2a2a26]">
                  {view === 'finance' && <><span className="font-semibold">{(data.pendingRefunds || 0) + Number(data.finance?.pendingCount || 0)}</span> item(s) awaiting MD/CEO decision.</>}
                  {view === 'hr' && <><span className="font-semibold">{data.pendingLeaves || 0}</span> leave request(s) pending your decision.</>}
                  {showCrm && <>Action needed: <span className="font-semibold">{data.overdueLeads.length}</span> overdue follow-ups, <span className="font-semibold">{data.overdueTasks}</span> overdue tasks{approvals > 0 && view !== 'staff' ? <>, <span className="font-semibold">{approvals}</span> pending approvals</> : null}.</>}
                </div>
              </div>
              <div className="flex gap-2 flex-wrap text-xs">
                {actions.map((a) => <Link key={a.href} className="btn-secondary" href={a.href}>{a.label}</Link>)}
              </div>
            </div>
          </div>
        );
      })()}

      {showCrm && (
        <div className="card p-5 md:p-6 overflow-hidden relative">
          <div className="absolute right-0 top-0 h-full w-1/3 bg-gradient-to-l from-[#b8f02a]/10 to-transparent pointer-events-none" />
          <div className="flex items-center justify-between mb-5 gap-2">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-500 mb-1">Pipeline view</div>
              <h2 className="font-semibold text-xl tracking-tight">Vertical command board</h2>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Live counts</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4 perspective">
            {data.byVertical.map((v: any, i: number) => (
              <Link key={v.vertical} href={v.vertical === 'IMMIGRATION' ? '/immigration' : v.vertical === 'ACADEMY' ? '/academy' : v.vertical === 'MBBS' ? '/mbbs' : v.vertical === 'EDUCATION' ? '/education' : v.vertical === 'FOUNDATION' ? '/foundation' : '/infra'} className="tilt-card shine rounded-2xl border border-[#dde1d7] bg-white p-4 block" style={{ animationDelay: `${i * 70}ms` }}>
                <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">{v.vertical}</div>
                <div className="mt-4 text-3xl sm:text-4xl font-bold tracking-tight text-[#141414]">{v._count._all}</div>
                <div className="mt-3 h-1.5 rounded-full bg-[#eef1e8] overflow-hidden"><div className="h-full bg-[#b8f02a]" style={{ width: `${Math.max(12, Math.round((v._count._all / maxVertical) * 100))}%` }} /></div>
                <div className="mt-3 text-xs text-slate-500">Open workspace →</div>
              </Link>
            ))}
            {data.byVertical.length === 0 && <div className="text-sm text-slate-500 col-span-full">No leads in your scope yet.</div>}
          </div>
        </div>
      )}

      {showCrm && (isLeadershipView(view) || view === 'operations' || view === 'team') && (
        <div className="card tilt-card p-5">
          <div className="flex items-center justify-between mb-4 gap-2">
            <div>
              <h2 className="font-semibold text-lg tracking-tight">{view === 'team' ? 'Team calls today' : "Today's employee calls"}</h2>
              <p className="text-xs text-slate-500 mt-1">From the official-phone call sync (IST day). Name, role, calls, talk time.</p>
            </div>
            <Link href="/calls" className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#7a1f2d] underline">Open call logs</Link>
          </div>
          <div className="overflow-x-auto"><table className="table"><thead><tr><th>Employee</th><th>Role / Dept</th><th>Calls</th><th>Connected</th><th>Missed</th><th>Unique</th><th>Talk time</th></tr></thead><tbody>
            {data.callsByEmployee.map((r: any) => (<tr key={r.employee.id}><td className="font-medium">{r.employee.firstName} {r.employee.lastName || ''}<div className="text-xs text-slate-500">{r.employee.employeeCode || ''}</div></td><td>{r.employee.designation || '-'}<div className="text-xs text-slate-500">{r.employee.department || ''}</div></td><td>{r.calls}</td><td>{r.connected}</td><td>{r.missed}</td><td>{r.unique}</td><td className="font-medium">{fmtDur(r.durationSeconds)}</td></tr>))}
            {data.callsByEmployee.length === 0 && <tr><td colSpan={7} className="text-slate-500 py-6">No calls synced today yet.</td></tr>}
          </tbody></table></div>
        </div>
      )}

      {showCrm && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 perspective">
          <div className="card tilt-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-lg tracking-tight">Overdue follow-ups</h2>
              <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-slate-500">Leads</span>
            </div>
            <div className="overflow-x-auto"><table className="table"><thead><tr><th>Lead</th><th>Owner</th><th>Due</th><th>Status</th></tr></thead><tbody>
              {data.overdueLeads.map((l: any) => (<tr key={l.id}><td><Link className="text-[#141414] underline decoration-[#b8f02a] decoration-2 hover:bg-[#f7fee7]" href={`/leads/${l.id}`}>{l.person.firstName} {l.person.lastName || ''}</Link></td><td>{l.owner?.name || '-'}</td><td className="text-slate-600 whitespace-nowrap">{fmtDate(l.nextFollowUpAt)}</td><td><span className="badge badge-warn">{l.status}</span></td></tr>))}
              {data.overdueLeads.length === 0 && <tr><td colSpan={4} className="text-slate-500 py-6">No overdue follow-ups.</td></tr>}
            </tbody></table></div>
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
                  {data.recentLeads.map((l: any) => (
                    <tr key={l.id}><td><Link className="text-[#141414] underline decoration-[#b8f02a] decoration-2 hover:bg-[#f7fee7]" href={`/leads/${l.id}`}>{l.person.firstName} {l.person.lastName || ''}</Link></td><td>{l.vertical}</td><td><span className="badge badge-info">{l.status}</span></td><td>{l.owner?.name || '-'}</td></tr>
                  ))}
                  {data.recentLeads.length === 0 && <tr><td colSpan={4} className="text-slate-500 py-6">No leads yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
