/**
 * Idempotent role/permission sync for the owner-approved roles in src/lib/org.ts.
 *
 *   npx tsx scripts/sync-roles.ts        (or: npm run roles:sync)
 *
 * - Creates missing permissions and approved roles.
 * - Adds missing RolePermission rows for approved roles.
 * - NEVER deletes roles, permissions, or existing grants (legacy roles such as
 *   Counsellor / Finance / Faculty stay untouched and keep their permissions).
 * - Does not create users or touch passwords.
 */
import { loadEnvFile } from './lib/env';
loadEnvFile();

import { PrismaClient } from '@prisma/client';
import { ALL_PERMISSION_KEYS, APPROVED_ROLES, ROLE_PERMISSIONS } from '../src/lib/org';

const prisma = new PrismaClient();

async function main() {
  const roleDescriptions: Record<string, string> = {
    'Super Admin': 'Owner break-glass administrator and finance approver',
    MD: 'Managing Director — finance approver, org-wide visibility',
    CEO: 'Chief Executive Officer — finance approver, org-wide visibility',
    'HR Manager': 'HR administration across all employees',
    'Operations Manager': 'Operations lead for CRM and delivery verticals, plus inventory',
    'Team Leader': 'Leads a team: team-scoped CRM, immigration, academy, legal, attendance and leave; assigns tasks to the team',
    Employee: 'Standard employee: own tasks, create leads and attendance only',
    'Finance Manager': 'Records finances; final approval stays with MD/CEO',
    Trainer: 'Trainer: CRM, Academy student entry/attendance/assessments, documents, legal, reports',
    Reception: 'Reception: trainer access plus immigration lead intake (language level, fee received)',
  };

  let permissionsCreated = 0;
  const permissionKeys = new Set<string>(ALL_PERMISSION_KEYS);
  for (const role of APPROVED_ROLES) for (const p of ROLE_PERMISSIONS[role]) permissionKeys.add(p);

  for (const key of Array.from(permissionKeys).sort()) {
    const existing = await prisma.permission.findUnique({ where: { key } });
    if (!existing) {
      await prisma.permission.create({ data: { key, description: key } });
      permissionsCreated += 1;
    }
  }

  let rolesCreated = 0;
  let grantsCreated = 0;
  const summary: string[] = [];

  for (const role of APPROVED_ROLES) {
    const existingRole = await prisma.role.findUnique({ where: { name: role }, include: { permissions: { include: { permission: true } } } });
    const dbRole = existingRole
      ? await prisma.role.update({ where: { id: existingRole.id }, data: { description: roleDescriptions[role] || existingRole.description, isSystem: true } })
      : await prisma.role.create({ data: { name: role, description: roleDescriptions[role], isSystem: true } });
    if (!existingRole) rolesCreated += 1;

    const have = new Set((existingRole?.permissions || []).map((rp) => rp.permission.key));
    for (const key of ROLE_PERMISSIONS[role]) {
      if (have.has(key)) continue;
      const perm = await prisma.permission.findUnique({ where: { key } });
      if (!perm) continue;
      await prisma.rolePermission.create({ data: { roleId: dbRole.id, permissionId: perm.id } });
      grantsCreated += 1;
    }
    summary.push(`  ${role.padEnd(20)} +${ROLE_PERMISSIONS[role].filter((k) => !have.has(k)).length} new grant(s)`);
  }

  const allRoles = await prisma.role.findMany({ select: { name: true }, orderBy: { name: 'asc' } });
  const legacy = allRoles.map((r) => r.name).filter((n) => !(APPROVED_ROLES as readonly string[]).includes(n));

  console.log('Role sync complete (additive only — nothing was removed).');
  console.log(`  Permissions created: ${permissionsCreated}`);
  console.log(`  Roles created: ${rolesCreated}`);
  console.log(`  Role-permission grants added: ${grantsCreated}`);
  console.log('Approved roles:');
  for (const line of summary) console.log(line);
  if (legacy.length) {
    console.log(`Legacy roles preserved untouched: ${legacy.join(', ')}`);
    console.log('Re-assign users from legacy roles in Settings → Users & Roles when ready.');
  }
}

main()
  .catch((e) => {
    console.error('Role sync failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
