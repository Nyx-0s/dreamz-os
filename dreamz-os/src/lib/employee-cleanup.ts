import { prisma } from '@/lib/prisma';
import { auditLog } from '@/lib/audit';

/** Accounts holding any of these roles are kept; everyone else is archived. */
export const EXECUTIVE_KEEP_ROLES = ['Super Admin', 'MD', 'CEO'];

export type PurgeSummary = {
  dryRun: boolean;
  kept: { name: string; email: string; roles: string[] }[];
  removed: { name: string; email: string; roles: string[] }[];
  usersArchived: number;
  employeesArchived: number;
};

/**
 * Remove (archive) every staff account that is not Super Admin, MD or CEO.
 *
 * Nothing is hard-deleted, so leads, audit logs and history stay intact:
 *  - User: status = INACTIVE, deletedAt = now, role grants and extra permissions cleared.
 *  - Employee: deletedAt = now, status = INACTIVE, manager links pointing at them cleared.
 * Archived users can no longer sign in, and re-appear nowhere in the employee pickers,
 * attendance or HR lists. Super Admin can then add people back one by one with exactly
 * the roles and permissions they need.
 */
export async function purgeNonExecutives(actorId?: string | null, opts: { dryRun?: boolean } = {}): Promise<PurgeSummary> {
  const dryRun = !!opts.dryRun;
  const users = await prisma.user.findMany({
    where: { deletedAt: null },
    select: {
      id: true, name: true, email: true, status: true,
      roles: { select: { role: { select: { name: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const roleNames = (u: (typeof users)[number]) => u.roles.map((r) => r.role.name);
  const keep = users.filter((u) => roleNames(u).some((r) => EXECUTIVE_KEEP_ROLES.includes(r)));
  const remove = users.filter((u) => !roleNames(u).some((r) => EXECUTIVE_KEEP_ROLES.includes(r)));

  const kept = keep.map((u) => ({ name: u.name, email: u.email, roles: roleNames(u) }));
  const removed = remove.map((u) => ({ name: u.name, email: u.email, roles: roleNames(u) }));

  if (dryRun) {
    return { dryRun, kept, removed, usersArchived: 0, employeesArchived: 0 };
  }

  const keepUserIds = keep.map((u) => u.id);
  const removeUserIds = remove.map((u) => u.id);
  const now = new Date();

  const keptEmployees = await prisma.employee.findMany({
    where: { deletedAt: null, userId: { in: keepUserIds } },
    select: { id: true },
  });
  const keptEmployeeIds = keptEmployees.map((e) => e.id);

  // Employees tied to removed users, plus any unlinked employee records.
  const employeesToArchive = await prisma.employee.findMany({
    where: {
      deletedAt: null,
      OR: [{ userId: { in: removeUserIds } }, { userId: null }],
    },
    select: { id: true },
  });
  const employeeIds = employeesToArchive.map((e) => e.id);

  const result = await prisma.$transaction(async (tx) => {
    let usersArchived = 0;
    let employeesArchived = 0;

    if (employeeIds.length > 0) {
      await tx.employee.updateMany({ where: { managerId: { in: employeeIds } }, data: { managerId: null } });
      const emp = await tx.employee.updateMany({
        where: { id: { in: employeeIds } },
        data: { deletedAt: now, status: 'INACTIVE', managerId: null },
      });
      employeesArchived = emp.count;
    }
    if (removeUserIds.length > 0) {
      await tx.userRole.deleteMany({ where: { userId: { in: removeUserIds } } });
      await tx.userPermission.deleteMany({ where: { userId: { in: removeUserIds } } });
      const usr = await tx.user.updateMany({
        where: { id: { in: removeUserIds } },
        data: { deletedAt: now, status: 'INACTIVE' },
      });
      usersArchived = usr.count;
    }
    return { usersArchived, employeesArchived };
  });

  await auditLog({
    actorId: actorId ?? null,
    action: 'DELETE',
    entityType: 'User',
    summary: `Archived ${result.usersArchived} non-executive account(s) and ${result.employeesArchived} employee record(s); kept ${kept.length} (${kept.map((k) => k.email).join(', ') || 'none'})`,
    after: { kept: kept.map((k) => k.email), removed: removed.map((r) => r.email), keptEmployeeIds: keptEmployeeIds.length },
  });

  return { dryRun, kept, removed, ...result };
}
