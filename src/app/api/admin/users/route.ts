import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireAdminRole, canAssignRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { generateTemporaryPassword } from '@/lib/password';
import { DEPARTMENTS, APPROVED_ROLES } from '@/lib/org';
import { staffEmailFromName, uniqueStaffEmail, STAFF_EMAIL_DOMAIN } from '@/lib/employee-email';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  name: z.string().min(2).max(120),
  // Optional: when left blank the address is derived from the person's first name (firstname@dreamz.local).
  email: z.union([z.string().email(), z.literal('')]).optional(),
  roles: z.array(z.string().min(1)).min(1),
  department: z.string().optional(),
  designation: z.string().max(120).optional(),
  createEmployee: z.boolean().optional(),
});

/** Admin-only user directory with role + department mapping and direct permission grants (no credential material ever returned). */
export async function GET() {
  try {
    const actor = await requireAdminRole();
    await auditLog({ actorId: actor.id, action: 'READ', entityType: 'UserAdmin', entityId: 'directory', summary: 'Listed users for admin' });
    const [users, catalog, employees] = await Promise.all([
      prisma.user.findMany({
        where: { deletedAt: null },
        select: {
          id: true, name: true, email: true, status: true, mustChangePassword: true, passwordChangedAt: true, createdAt: true,
          orgUnit: { select: { id: true, name: true } },
          roles: { include: { role: { select: { name: true } } } },
          permissions: { include: { permission: { select: { key: true } } } },
          employee: { select: { id: true, department: true, designation: true, employeeCode: true, managerId: true, manager: { select: { firstName: true, lastName: true } } } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.permission.findMany({ select: { key: true, description: true }, orderBy: { key: 'asc' } }),
      // Active employees for the "Reports to" picker in the access editor (name only, no secrets).
      prisma.employee.findMany({
        where: { deletedAt: null, status: 'ACTIVE' },
        select: { id: true, firstName: true, lastName: true, department: true, designation: true, userId: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        take: 500,
      }),
    ]);
    return ok({
      users: users.map((u) => ({
        id: u.id, name: u.name, email: u.email, status: u.status,
        mustChangePassword: u.mustChangePassword, passwordChangedAt: u.passwordChangedAt, createdAt: u.createdAt,
        roles: (u.roles || []).map((r) => r.role.name),
        // Direct grants for this person only — separate from what their role bundle already gives.
        directPermissions: (u.permissions || []).map((p) => p.permission.key),
        department: u.employee?.department || u.orgUnit?.name || null,
        designation: u.employee?.designation || null,
        employeeId: u.employee?.id || null,
        managerId: u.employee?.managerId || null,
        managerName: u.employee?.manager ? [u.employee.manager.firstName, u.employee.manager.lastName].filter(Boolean).join(' ') : null,
      })),
      employees: employees.map((e) => ({
        id: e.id, name: [e.firstName, e.lastName].filter(Boolean).join(' '), department: e.department || null,
        designation: e.designation || null, userId: e.userId || null,
      })),
      roles: APPROVED_ROLES,
      departments: DEPARTMENTS,
      permissionCatalog: catalog,
      emailDomain: STAFF_EMAIL_DOMAIN,
    });
  } catch (e) { return handleApiError(e); }
}

/** Create a real user with a generated temporary password; forces change on first sign-in. Only bcrypt hash is stored. */
export async function POST(req: NextRequest) {
  try {
    const actor = await requireAdminRole();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `admin-user-create:${actor.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const fullName = d.name.trim();
    const roleNames = Array.from(new Set(d.roles.map((r) => r.trim()).filter(Boolean)));
    if (d.department && !(DEPARTMENTS as readonly string[]).includes(d.department)) return bad('Unknown department', 400);

    // Roles are validated on the server; only a Super Admin may create another Super Admin.
    const dbRoles = await prisma.role.findMany({ where: { name: { in: roleNames } }, select: { id: true, name: true } });
    const missing = roleNames.filter((r) => !dbRoles.some((x) => x.name === r));
    if (missing.length) return bad(`Unknown role(s): ${missing.join(', ')}. Run the role sync before assigning them.`, 400);
    const cannotAssign = roleNames.filter((r) => !canAssignRole(actor, r));
    if (cannotAssign.length) return bad(`Only a Super Admin can assign the role: ${cannotAssign.join(', ')}`, 403);

    // Employee email policy: personal name at the company domain unless an explicit address is typed.
    let email: string;
    const typed = (d.email || '').trim().toLowerCase();
    if (typed) {
      email = typed;
    } else {
      const derived = staffEmailFromName(fullName);
      if (!derived) return bad('The name needs at least one letter or digit to build an email address', 400);
      email = await uniqueStaffEmail(fullName, async (candidate) => !!(await prisma.user.findUnique({ where: { email: candidate }, select: { id: true } })));
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return bad('A user with this email already exists', 409);

    const tempPassword = generateTemporaryPassword(16);
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const parts = fullName.split(/\s+/);
    const firstName = parts[0];
    const lastName = parts.slice(1).join(' ') || undefined;

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: fullName, email, passwordHash, status: 'ACTIVE', mustChangePassword: true,
          roles: { create: dbRoles.map((r) => ({ roleId: r.id })) },
        },
        select: { id: true, name: true, email: true, mustChangePassword: true, roles: { include: { role: { select: { name: true } } } } },
      });
      // Every account gets a linked Employee record so dashboards, task assignment and HR self-service work.
      await tx.employee.create({
        data: { userId: user.id, firstName, lastName, email, department: d.department || null, designation: d.designation || null, status: 'ACTIVE' },
      });
      return user;
    });

    await auditLog({ actorId: actor.id, action: 'CREATE_USER', entityType: 'User', entityId: created.id, summary: `Created user ${created.email} with roles ${roleNames.join(', ')} (temporary password issued)`, after: { email: created.email, roles: roleNames, department: d.department || null } });

    // Temporary password is returned exactly once to the issuing admin; it is never stored in plaintext or audit logs.
    return ok({ user: { id: created.id, name: created.name, email: created.email, roles: created.roles.map((r) => r.role.name), mustChangePassword: created.mustChangePassword }, temporaryPassword: tempPassword }, 201);
  } catch (e) { return handleApiError(e); }
}
