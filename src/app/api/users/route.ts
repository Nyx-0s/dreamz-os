import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    // Admin/manager-only user directory. Scoped purpose: assignment pickers / admin ops.
    const user = await requirePermission('settings.*').catch(async () => {
      const u = await requirePermission('admin.*');
      return u;
    });
    if (!isManagerRole(user)) return bad('Forbidden', 403);
    await auditLog({ actorId: user.id, action: 'READ', entityType: 'UserDirectory', entityId: 'directory', summary: 'Listed active users' });
    const users = await prisma.user.findMany({ where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true, name: true, email: true, roles: { include: { role: true } } }, orderBy: { name: 'asc' } });
    return ok({ users: users.map(u => ({ id: u.id, name: u.name, email: u.email, roles: u.roles.map(r => r.role.name) })) });
  } catch (e) { return handleApiError(e); }
}
