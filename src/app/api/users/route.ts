import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

export async function GET() {
  try {
    const user = await requirePermission('crm.*'); // needed for owner assignment; keep read-only
    // audit access to user directory for traceability
    await auditLog({ actorId: user.id, action: 'READ', entityType: 'UserDirectory', entityId: 'directory', summary: 'Listed active users' });
    const users = await prisma.user.findMany({ where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true, name: true, email: true, roles: { include: { role: true } } }, orderBy: { name: 'asc' } });
    return ok({ users: users.map(u => ({ id: u.id, name: u.name, email: u.email, roles: u.roles.map(r => r.role.name) })) });
  } catch (e) { return handleApiError(e); }
}
