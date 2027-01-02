import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requireAdminRole } from '@/lib/rbac';
import { APPROVED_ROLES, DEPARTMENTS, ROLE_PERMISSIONS } from '@/lib/org';

export const dynamic = 'force-dynamic';

/** Admin: permission visibility — what each role grants (read-only). */
export async function GET() {
  try {
    await requireAdminRole();
    const roles = await prisma.role.findMany({
      select: {
        id: true, name: true, description: true, isSystem: true,
        _count: { select: { users: true } },
        permissions: { include: { permission: { select: { key: true } } } },
      },
      orderBy: { name: 'asc' },
    });
    const dbNames = new Set(roles.map((r) => r.name));
    // Approved roles that have not been provisioned yet are shown so admins know to run the role sync.
    const pending = APPROVED_ROLES.filter((r) => !dbNames.has(r)).map((name) => ({
      id: `pending:${name}`, name, description: 'Not provisioned yet — run npm run roles:sync', isSystem: true, _count: { users: 0 },
      permissions: (ROLE_PERMISSIONS[name] || []).map((key) => ({ permission: { key } })),
    }));
    return ok({
      roles: [
        ...roles.map((r) => ({ id: r.id, name: r.name, description: r.description, isSystem: r.isSystem, users: r._count.users, permissions: r.permissions.map((p) => p.permission.key) })),
        ...pending.map((r) => ({ id: r.id, name: r.name, description: r.description, isSystem: true, users: 0, permissions: r.permissions.map((p) => p.permission.key), pending: true })),
      ],
      departments: DEPARTMENTS,
      approvedRoles: APPROVED_ROLES,
    });
  } catch (e) { return handleApiError(e); }
}
