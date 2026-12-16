import { prisma } from '@/lib/prisma';
import { isManagerRole, ownedWhere, type SessionUser } from '@/lib/rbac';

/**
 * AI data access must be permission-scoped and must never bypass Dreamz OS RBAC.
 * This helper returns a Prisma where clause for lead access based on the caller.
 */
export function leadScopeForUser(user: SessionUser) {
  const scope = ownedWhere(user) as any;
  return { AND: [{ deletedAt: null }, scope] };
}

export async function getScopedLeadForAI(user: SessionUser, leadId: string) {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, ...(leadScopeForUser(user) as any) },
    include: {
      person: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, city: true, state: true, country: true } },
      source: true,
      campaign: true,
      owner: { select: { id: true, name: true } },
      interactions: { orderBy: { occurredAt: 'desc' }, take: 20, select: { id: true, type: true, direction: true, occurredAt: true, subject: true } },
      tasks: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, priority: true, dueAt: true, completedAt: true, title: true } },
      cases: { select: { id: true, status: true, vertical: true, currentStageId: true, updatedAt: true } },
    },
  });
  return lead;
}

export async function listScopedLeadsForAI(user: SessionUser, opts: { limit?: number; vertical?: string; includeConverted?: boolean }) {
  const where: any = leadScopeForUser(user);
  if (opts.vertical) where.AND.push({ vertical: opts.vertical });
  if (!opts.includeConverted) where.AND.push({ status: { notIn: ['CONVERTED', 'LOST', 'ARCHIVED'] } });
  return prisma.lead.findMany({
    where,
    include: {
      person: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, city: true, state: true, country: true } },
      source: true,
      campaign: true,
      interactions: { orderBy: { occurredAt: 'desc' }, take: 20, select: { id: true, type: true, direction: true, occurredAt: true } },
      tasks: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, status: true, priority: true, dueAt: true, completedAt: true } },
      cases: { select: { id: true, status: true, updatedAt: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: Math.min(200, Math.max(1, opts.limit || 50)),
  });
}

export function canUseAILeadIntelligence(user: SessionUser) {
  // Managers/admins or CRM users; actual permission checked by route.
  return isManagerRole(user) || user.permissions.includes('crm.*') || user.permissions.includes('crm.read');
}
