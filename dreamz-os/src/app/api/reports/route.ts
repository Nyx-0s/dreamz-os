import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission, hasPermission, isManagerRole, isFinanceApprover, crmScopeWhere, leadScopeWhere } from '@/lib/rbac';

/**
 * Role-scoped operational report.
 * - Org-wide managers see everything they have permission for.
 * - Team Leaders / staff see only their own (team) leads, cases and tasks.
 * - Finance is restricted unless the caller has finance.* or is an MD/CEO approver.
 * - HR/attendance is restricted unless the caller has hrms.* or is an MD/CEO approver.
 */
export async function GET() {
  try {
    const user = await requirePermission('reports.*');
    const canFinance = hasPermission(user, 'finance.*') || isFinanceApprover(user);
    const canHr = hasPermission(user, 'hrms.*') || isFinanceApprover(user);
    const orgWide = isManagerRole(user);
    const scope = orgWide ? {} : await crmScopeWhere(user);
    // Leads follow the lead scope (sheet leads only for their individual grantees); cases keep the CRM scope.
    const leadScope = await leadScopeWhere(user);
    const leadWhere: any = { AND: [{ deletedAt: null }, leadScope] };
    const caseWhere: any = { AND: [{ deletedAt: null }, scope] };
    const taskWhere: any = { AND: [{ status: { in: ['OPEN', 'IN_PROGRESS'] }, dueAt: { lte: new Date() } }, orgWide ? {} : { OR: [{ assigneeId: user.id }, { createdById: user.id }] }] };
    const interactionWhere: any = orgWide ? {} : { OR: [{ userId: user.id }, { lead: leadScope }, { case: scope }] };

    const [leadsTotal, leadsConverted, leadsByStatus, leadsByVertical, casesOpen, casesByVertical, paymentsReceived, refunds, charges, attendance, employees, tasksOverdue] = await Promise.all([
      prisma.lead.count({ where: leadWhere }),
      prisma.lead.count({ where: { AND: [leadWhere, { status: 'CONVERTED' }] } }),
      prisma.lead.groupBy({ by: ['status'], _count: { _all: true }, where: leadWhere }),
      prisma.lead.groupBy({ by: ['vertical'], _count: { _all: true }, where: leadWhere }),
      prisma.caseRecord.count({ where: { AND: [caseWhere, { status: { in: ['OPEN', 'IN_PROGRESS'] } }] } }),
      prisma.caseRecord.groupBy({ by: ['vertical', 'status'], _count: { _all: true }, where: caseWhere }),
      canFinance ? prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'RECEIVED' } }) : Promise.resolve({ _sum: { amount: 0 } }),
      canFinance ? prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'REFUNDED' } }) : Promise.resolve({ _sum: { amount: 0 } }),
      canFinance ? prisma.charge.findMany({ include: { allocations: { include: { payment: true } } } }) : Promise.resolve([] as any[]),
      canHr ? prisma.attendanceRecord.groupBy({ by: ['status'], _count: { _all: true } }) : Promise.resolve([] as any[]),
      canHr ? prisma.employee.count({ where: { deletedAt: null, status: 'ACTIVE' } }) : Promise.resolve(0),
      prisma.task.count({ where: taskWhere }),
    ]);
    const recentActivity = await prisma.interaction.findMany({ where: interactionWhere, orderBy: { occurredAt: 'desc' }, take: 10, include: { user: true, lead: { include: { person: true } }, case: true } });
    // Productivity table is manager-only; staff only get their own row.
    const counsellorStats = orgWide
      ? await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true, roles: { include: { role: true } }, _count: { select: { ownedLeads: true, ownedCases: true, interactions: true } } }, take: 50 })
      : await prisma.user.findMany({ where: { id: user.id }, select: { id: true, name: true, roles: { include: { role: true } }, _count: { select: { ownedLeads: true, ownedCases: true, interactions: true } } } });

    const outstanding = charges.reduce((s: number, c: any) => { const paid = c.allocations.filter((a: any) => a.payment.status === 'RECEIVED').reduce((a: number, x: any) => a + Number(x.amount), 0); return s + Math.max(0, Number(c.amount) - paid); }, 0);
    const totalCharged = charges.reduce((s: number, c: any) => s + Number(c.amount), 0);
    const conversionRate = leadsTotal ? Math.round((leadsConverted / leadsTotal) * 100) : 0;

    return ok({
      report: {
        scope: orgWide ? 'organisation' : 'team',
        leads: { total: leadsTotal, converted: leadsConverted, conversionRate, byStatus: leadsByStatus, byVertical: leadsByVertical },
        cases: { open: casesOpen, byVerticalStatus: casesByVertical },
        finance: canFinance ? { received: Number(paymentsReceived._sum.amount || 0), refunded: Number(refunds._sum.amount || 0), totalCharged, outstanding, net: Number(paymentsReceived._sum.amount || 0) - Number(refunds._sum.amount || 0) } : { restricted: true },
        hr: canHr ? { activeEmployees: employees, attendanceByStatus: attendance } : { restricted: true },
        operations: { overdueTasks: tasksOverdue },
        counsellors: counsellorStats.map((u: any) => ({ id: u.id, name: u.name, roles: u.roles.map((r: any) => r.role.name), leads: u._count.ownedLeads, cases: u._count.ownedCases, interactions: u._count.interactions })),
        recentActivity,
      },
    });
  } catch (e) { return handleApiError(e); }
}
