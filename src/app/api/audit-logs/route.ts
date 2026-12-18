import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
import { requirePermission, isManagerRole } from '@/lib/rbac';

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('settings.*').catch(async () => await requirePermission('reports.*'));
    // Audit explorer: admin roles and the HR Manager (for HR/payroll accountability) only.
    const { isAdminRole } = await import('@/lib/rbac');
    if (!isAdminRole(user) && !user.roles.includes('HR Manager')) return bad('Forbidden', 403);
    const sp = new URL(req.url).searchParams;
    const entityType = sp.get('entityType') || undefined;
    const action = sp.get('action') || undefined;
    const actorId = sp.get('actorId') || undefined;
    const q = sp.get('q') || undefined;
    const from = sp.get('from');
    const to = sp.get('to');
    const page = Math.max(1, Number(sp.get('page') || 1));
    const limit = Math.min(100, Math.max(1, Number(sp.get('limit') || 50)));
    const where: any = {};
    if (entityType) where.entityType = entityType;
    if (action) where.action = { contains: action, mode: 'insensitive' };
    if (actorId) where.actorId = actorId;
    if (q) {
      where.OR = [
        { summary: { contains: q, mode: 'insensitive' } },
        { entityType: { contains: q, mode: 'insensitive' } },
        { action: { contains: q, mode: 'insensitive' } },
        { entityId: { contains: q, mode: 'insensitive' } },
      ];
    }
    if (from || to) {
      where.createdAt = {};
      if (from) { const d = new Date(from); if (!isNaN(d.getTime())) where.createdAt.gte = d; }
      if (to) { const d = new Date(to); if (!isNaN(d.getTime())) { d.setHours(23,59,59,999); where.createdAt.lte = d; } }
    }
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({ where, include: { actor: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'desc' }, skip: (page-1)*limit, take: limit }),
      prisma.auditLog.count({ where }),
    ]);
    // Never expose secrets/sensitive raw payload blobs; return compact metadata.
    const items = logs.map((l:any) => ({
      id: l.id,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId,
      summary: l.summary,
      actor: l.actor ? { id: l.actor.id, name: l.actor.name } : null,
      createdAt: l.createdAt,
      hasBefore: !!l.before,
      hasAfter: !!l.after,
    }));
    return ok({ logs: items, pagination: { page, limit, total, pages: Math.ceil(total/limit) } });
  } catch (e) { return handleApiError(e); }
}
