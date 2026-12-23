import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireAdminRole, canManageUser, canAssignRole, canGrantPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { DEPARTMENTS } from '@/lib/org';

const patchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  roles: z.array(z.string().min(1)).min(1).optional(),
  // Per-user permission grants (keys such as "crm.*"). Replaces this user's direct grants only;
  // role-inherited permissions are untouched. Omit the field to leave grants as they are.
  permissions: z.array(z.string().min(1)).optional(),
  department: z.string().nullable().optional(),
  designation: z.string().max(120).nullable().optional(),
});

/** Admin: update a user's name, status, role assignments, direct permissions and department. Everything is validated on the server. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const actor = await requireAdminRole();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;

    const target = await prisma.user.findUnique({
      where: { id: id },
      include: {
        roles: { include: { role: true } },
        permissions: { include: { permission: true } },
        employee: true,
      },
    });
    if (!target || target.deletedAt) return bad('User not found', 404);

    const targetRoleNames = (target.roles || []).map((r) => r.role.name);
    // Super Admin is strictly above MD/CEO: only a Super Admin may edit another Super Admin account.
    if (!canManageUser(actor, { roles: targetRoleNames })) {
      return bad('Only a Super Admin can change a Super Admin account', 403);
    }

    // Safety rails against locking the organisation out of its own admin account.
    if (target.id === actor.id) {
      if (d.status === 'INACTIVE') return bad('You cannot deactivate your own account', 400);
      if (d.roles && !d.roles.includes('Super Admin')) return bad('You cannot remove your own Super Admin role', 400);
    }
    if (d.department && !(DEPARTMENTS as readonly string[]).includes(d.department)) return bad('Unknown department', 400);

    let roleRecords: { id: string; name: string }[] | null = null;
    if (d.roles) {
      const names = Array.from(new Set(d.roles.map((r) => r.trim()).filter(Boolean)));
      roleRecords = await prisma.role.findMany({ where: { name: { in: names } }, select: { id: true, name: true } });
      const missing = names.filter((n) => !roleRecords!.some((x) => x.name === n));
      if (missing.length) return bad(`Unknown role(s): ${missing.join(', ')}`, 400);
      const cannotAssign = names.filter((n) => !canAssignRole(actor, n));
      if (cannotAssign.length) return bad(`Only a Super Admin can assign the role: ${cannotAssign.join(', ')}`, 403);
    }

    let permissionRecords: { id: string; key: string }[] | null = null;
    if (d.permissions) {
      const keys = Array.from(new Set(d.permissions.map((k) => k.trim()).filter(Boolean)));
      permissionRecords = await prisma.permission.findMany({ where: { key: { in: keys } }, select: { id: true, key: true } });
      const missing = keys.filter((k) => !permissionRecords!.some((p) => p.key === k));
      if (missing.length) return bad(`Unknown permission(s): ${missing.join(', ')}. Run the role sync to provision permissions.`, 400);
      const forbidden = keys.filter((k) => !canGrantPermission(actor, k));
      if (forbidden.length) return bad(`Only a Super Admin can grant or revoke: ${forbidden.join(', ')}`, 403);
    }

    const directBefore = (target.permissions || []).map((p) => p.permission.key).sort();

    const updated = await prisma.$transaction(async (tx) => {
      if (roleRecords) {
        await tx.userRole.deleteMany({ where: { userId: target.id } });
        for (const r of roleRecords) await tx.userRole.create({ data: { userId: target.id, roleId: r.id } });
      }
      if (permissionRecords) {
        await tx.userPermission.deleteMany({ where: { userId: target.id } });
        for (const p of permissionRecords) await tx.userPermission.create({ data: { userId: target.id, permissionId: p.id, grantedById: actor.id } });
      }
      const user = await tx.user.update({
        where: { id: target.id },
        data: {
          ...(d.name ? { name: d.name.trim() } : {}),
          ...(d.status ? { status: d.status } : {}),
        },
        select: {
          id: true, name: true, email: true, status: true,
          roles: { include: { role: { select: { name: true } } } },
          permissions: { include: { permission: { select: { key: true } } } },
        },
      });
      if (d.department !== undefined || d.designation !== undefined) {
        if (target.employee) {
          await tx.employee.update({ where: { id: target.employee.id }, data: { department: d.department ?? target.employee.department, designation: d.designation ?? target.employee.designation } });
        } else if (d.department) {
          const parts = target.name.trim().split(/\s+/);
          await tx.employee.create({ data: { userId: target.id, firstName: parts[0], lastName: parts.slice(1).join(' ') || undefined, email: target.email, department: d.department, designation: d.designation || null, status: 'ACTIVE' } });
        }
      }
      return user;
    });

    const directAfter = (updated.permissions || []).map((p) => p.permission.key).sort();
    await auditLog({
      actorId: actor.id, action: 'UPDATE_USER_ACCESS', entityType: 'User', entityId: target.id,
      summary: `Updated user ${target.email}${permissionRecords ? ` (direct permissions: ${directAfter.join(', ') || 'none'})` : ''}`,
      before: { roles: targetRoleNames, status: target.status, name: target.name, department: target.employee?.department || null, permissions: directBefore },
      after: { roles: d.roles ?? undefined, status: d.status, name: d.name, department: d.department ?? undefined, permissions: permissionRecords ? directAfter : undefined },
    });
    return ok({ user: { ...updated, roles: (updated.roles || []).map((r) => r.role.name), directPermissions: directAfter } });
  } catch (e) { return handleApiError(e); }
}
