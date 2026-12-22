/**
 * Convert role-style employee addresses to the name-based policy: firstname.lastname@dreams.local
 *
 *   npm run users:name-emails -- --dry-run      (show the plan, change nothing)
 *   npm run users:name-emails                   (apply)
 *   npm run users:name-emails -- --all          (also convert custom addresses to name-based ones)
 *
 * By default it converts accounts whose address is a role mailbox (admin@, md@, hr@, finance@ …) or sits on
 * the legacy `@dreamz.local` domain used by the old demo seed. Addresses that are already name-based are left
 * alone, and so are custom addresses of real people unless `--all` is passed.
 *
 * Renames happen IN PLACE on the same User row: password hash, roles, per-user permissions, owned leads/cases,
 * tasks, messages, audit history and the linked Employee (manager links use employee ids) are all preserved.
 * The linked Employee.email is updated to match. Two people with the same name get `first.last2@`, `first.last3@` …
 */
import { loadEnvFile } from './lib/env';
loadEnvFile();

import { PrismaClient } from '@prisma/client';
import { employeeEmailFromName, isNameBasedEmployeeEmail, EMPLOYEE_EMAIL_DOMAIN } from '../src/lib/employee-email';

const prisma = new PrismaClient();

/** Local parts that are role mailboxes rather than a person's name. */
const ROLE_MAILBOXES = new Set([
  'admin', 'md', 'ceo', 'hr', 'ops', 'lead', 'finance', 'accounts', 'counsellor', 'counselor', 'telecaller',
  'immigration', 'academy', 'mbbs', 'education', 'marketing', 'it', 'foundation', 'infra', 'info', 'contact',
  'office', 'team', 'manager', 'director', 'support', 'sales', 'reception', 'frontdesk', 'system',
]);

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const convertAll = args.includes('--all');

function isRoleOrLegacyAddress(email: string): boolean {
  const [local, domain] = email.toLowerCase().split('@');
  if (!local || !domain) return true;
  if (domain === 'dreamz.local') return true; // legacy demo domain
  return ROLE_MAILBOXES.has(local);
}

async function main() {
  const users = await prisma.user.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, email: true, employee: { select: { id: true, email: true } } },
    orderBy: { createdAt: 'asc' },
  });

  // Every address currently in use is reserved, so a rename can never collide with another account.
  const taken = new Set(users.map((u) => u.email.toLowerCase()));

  type Plan = { id: string; name: string; from: string; to: string; employeeId?: string; employeeEmail?: string | null; skip?: string };
  const plans: Plan[] = [];

  for (const u of users) {
    const current = u.email.toLowerCase();
    const shouldConvert = isRoleOrLegacyAddress(current) || (convertAll && !isNameBasedEmployeeEmail(current));
    if (!shouldConvert) continue;

    const base = employeeEmailFromName(u.name);
    if (!base) {
      plans.push({ id: u.id, name: u.name, from: u.email, to: '', employeeId: u.employee?.id, skip: 'name has no usable letters/digits' });
      continue;
    }

    const baseLocal = base.split('@')[0];
    let candidate = base;
    for (let n = 2; taken.has(candidate) && candidate !== current; n++) candidate = `${baseLocal}${n}@${EMPLOYEE_EMAIL_DOMAIN}`;

    if (candidate === current) continue; // already name-based
    plans.push({ id: u.id, name: u.name, from: u.email, to: candidate, employeeId: u.employee?.id, employeeEmail: u.employee?.email ?? null });
  }

  // Employee records without a login (e.g. trainers, support staff) get the same policy for their contact email.
  const soloEmployees = await prisma.employee.findMany({
    where: { deletedAt: null, userId: null, NOT: { email: null } },
    select: { id: true, firstName: true, lastName: true, email: true },
    orderBy: { createdAt: 'asc' },
  });
  const empChanges: { id: string; name: string; from: string; to: string }[] = [];
  for (const e of soloEmployees) {
    const current = (e.email || '').toLowerCase();
    if (!current || !isRoleOrLegacyAddress(current) && !(convertAll && !isNameBasedEmployeeEmail(current))) continue;
    const base = employeeEmailFromName(`${e.firstName} ${e.lastName || ''}`.trim());
    if (!base) continue;
    const baseLocal = base.split('@')[0];
    let candidate = base;
    for (let n = 2; taken.has(candidate) && candidate !== current; n++) candidate = `${baseLocal}${n}@${EMPLOYEE_EMAIL_DOMAIN}`;
    if (candidate === current) continue;
    taken.add(candidate);
    empChanges.push({ id: e.id, name: `${e.firstName} ${e.lastName || ''}`.trim(), from: e.email || '', to: candidate });
  }

  const changes = plans.filter((p) => !p.skip);
  const skipped = plans.filter((p) => p.skip);

  if (changes.length === 0 && empChanges.length === 0) {
    console.log(`Nothing to rename — all ${users.length} account(s) already use a name-based or custom address.`);
  } else if (changes.length > 0) {
    console.log(`${dryRun ? '[dry run] ' : ''}Renaming ${changes.length} account(s) to firstname.lastname@${EMPLOYEE_EMAIL_DOMAIN}:\n`);
    const w = Math.max(...changes.map((p) => p.from.length));
    for (const p of changes) console.log(`  ${p.name}  ·  ${p.from.padEnd(w)}  ->  ${p.to}`);
  }
  for (const p of skipped) console.log(`  skipped: ${p.name} <${p.from}> — ${p.skip}`);
  if (empChanges.length) {
    console.log(`\nEmployee records without a login (${empChanges.length}):`);
    for (const p of empChanges) console.log(`  ${p.name}  ·  ${p.from}  ->  ${p.to}`);
  }

  const total = changes.length + empChanges.length;
  if (dryRun || total === 0) {
    if (dryRun && total) console.log('\nDry run only — nothing was changed. Re-run without --dry-run to apply.');
    return;
  }

  for (const p of changes) {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: p.id }, data: { email: p.to } });
      if (p.employeeId) await tx.employee.update({ where: { id: p.employeeId }, data: { email: p.to } });
    });
  }
  for (const p of empChanges) {
    await prisma.employee.update({ where: { id: p.id }, data: { email: p.to } });
  }
  console.log(`\nDone. ${changes.length} login(s) and ${empChanges.length} employee record(s) renamed in place; passwords, roles, permissions, records and employee links are unchanged.`);
  console.log('People sign in with their new name-based address from now on.');
}

main()
  .catch((e) => {
    console.error('Rename failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
