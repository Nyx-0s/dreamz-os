import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission, hasPermission, isManagerRole } from '@/lib/rbac';

export async function GET() {
  try {
    const user = await requirePermission('reports.*');
    const canFinance = hasPermission(user, 'finance.*') || isManagerRole(user);
    const now = new Date();
    const [leadsTotal, leadsConverted, leadsByStatus, leadsByVertical, casesOpen, casesByVertical, paymentsReceived, refunds, charges, attendance, employees, tasksOverdue, recentActivity, counsellorStats] = await Promise.all([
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
      prisma.interaction.findMany({ orderBy: { occurredAt: 'desc' }, take: 10, include: { user: true, lead: { include: { person: true } }, case: true } }),
      prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true, roles: { include: { role: true } }, _count: { select: { ownedLeads: true, ownedCases: true, interactions: true } } }, take: 50 }),
    ]);

    const outstanding = charges.reduce((s,c)=>{ const paid=c.allocations.filter(a=>a.payment.status==='RECEIVED').reduce((a,x)=>a+Number(x.amount),0); return s + Math.max(0, Number(c.amount)-paid); },0);
    const totalCharged = charges.reduce((s,c)=>s+Number(c.amount),0);
    const conversionRate = leadsTotal ? Math.round((leadsConverted / leadsTotal) * 100) : 0;

    return ok({
      report: {
        leads: { total: leadsTotal, converted: leadsConverted, conversionRate, byStatus: leadsByStatus, byVertical: leadsByVertical },
        cases: { open: casesOpen, byVerticalStatus: casesByVertical },
        finance: canFinance ? { received: Number(paymentsReceived._sum.amount || 0), refunded: Number(refunds._sum.amount || 0), totalCharged, outstanding, net: Number(paymentsReceived._sum.amount || 0) - Number(refunds._sum.amount || 0) } : { restricted: true },
        hr: { activeEmployees: employees, attendanceByStatus: attendance },
        operations: { overdueTasks: tasksOverdue },
        counsellors: counsellorStats.map(u => ({ id: u.id, name: u.name, roles: u.roles.map(r=>r.role.name), leads: u._count.ownedLeads, cases: u._count.ownedCases, interactions: u._count.interactions })),
        recentActivity,
      }
    });
  } catch (e) { return handleApiError(e); }
}
