/**
 * LOCAL DEVELOPMENT ACCOUNTS — one demo login per approved role and per department.
 *
 *   npm run users:dev-accounts            (or: npx tsx scripts/dev-accounts.ts)
 *   npm run users:dev-accounts -- --password "SomeOther@12345"
 *
 * EMAIL POLICY: every login is the person's own name — firstname.lastname@dreams.local
 * (built with src/lib/employee-email.ts). No role-style addresses (hr@, finance@, admin@ …) are created.
 *
 * What it does (idempotent, additive — never deletes users, employees or roles):
 *   - Finds the existing demo account for each person (by new email, by the old role-style email, or by
 *     the linked Employee's employee code) and RENAMES it in place to the name-based email. The user id,
 *     password history, roles, audit trail, owned records and employee links are preserved.
 *   - Upserts the demo accounts listed in ACCOUNTS with a known development password
 *     (default "Password@123", the same one used by prisma/seed.ts) and sets their role to the
 *     approved role from src/lib/org.ts (legacy seed roles on these accounts are replaced).
 *   - Creates/updates the linked Employee record (name, email, department, designation, manager) so
 *     HRMS self-service, Team Leader scoping and dashboards have real data to work with.
 *
 * SAFETY: refuses to run against a non-local database or when NODE_ENV=production, so it can
 * never reset passwords on a live server. Real onboarding on a server is `npm run users:onboard`
 * (temporary password + forced change); to convert real accounts to name-based emails use
 * `npm run users:name-emails -- --dry-run` first.
 */
import { loadEnvFile } from './lib/env';
loadEnvFile();

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { APPROVED_ROLES, isApprovedDepartment, isApprovedRole } from '../src/lib/org';
import { passwordPolicyError } from '../src/lib/password';
import { employeeEmailFromName } from '../src/lib/employee-email';

const prisma = new PrismaClient();
const BCRYPT_COST = 12;
const DEFAULT_PASSWORD = 'Password@123';

type DemoAccountBase = {
  name: string;
  role: (typeof APPROVED_ROLES)[number];
  department: string;
  designation: string;
  /** Employee code doubles as the stable key for manager links and for finding the account during renames. */
  code: string;
  managerCode?: string;
  /** Addresses this account used before the name-based email policy (matched so they are renamed, not duplicated). */
  legacyEmails?: string[];
};
type DemoAccount = DemoAccountBase & { email: string };

// Emails are never typed here — they are always derived from the person's name (firstname.lastname@dreams.local).
// The people are synthetic demo identities; the Super Admin is the owner's own account ("System Admin").
const ACCOUNTS: DemoAccount[] = ([
  { name: 'System Admin', role: 'Super Admin', department: 'Management', designation: 'System Administrator', code: 'DZ-DEV-001', legacyEmails: ['admin@dreamz.local'] },
  { name: 'Rakesh Sharma', role: 'MD', department: 'Management', designation: 'Managing Director', code: 'DZ-DEV-002', legacyEmails: ['md@dreamz.local'] },
  { name: 'Anita Verma', role: 'CEO', department: 'Management', designation: 'Chief Executive Officer', code: 'DZ-DEV-003', legacyEmails: ['ceo@dreamz.local'] },

  { name: 'Neha Gupta', role: 'HR Manager', department: 'HR & Administration', designation: 'HR Manager', code: 'DZ-DEV-004', managerCode: 'DZ-DEV-002', legacyEmails: ['hr@dreamz.local'] },
  { name: 'Vikram Singh', role: 'Operations Manager', department: 'Immigration', designation: 'Operations Manager', code: 'DZ-DEV-005', managerCode: 'DZ-DEV-002', legacyEmails: ['ops@dreamz.local'] },
  { name: 'Pooja Malik', role: 'Team Leader', department: 'Sales & Counselling', designation: 'Counselling Team Lead', code: 'DZ-DEV-006', managerCode: 'DZ-DEV-005', legacyEmails: ['lead@dreamz.local'] },
  { name: 'Sanjay Bansal', role: 'Finance Manager', department: 'Finance', designation: 'Finance Manager', code: 'DZ-DEV-007', managerCode: 'DZ-DEV-002', legacyEmails: ['finance@dreamz.local'] },

  { name: 'Priya Sharma', role: 'Employee', department: 'Sales & Counselling', designation: 'Counsellor', code: 'DZ-DEV-101', managerCode: 'DZ-DEV-006', legacyEmails: ['counsellor@dreamz.local'] },
  { name: 'Ravi Kumar', role: 'Employee', department: 'Sales & Counselling', designation: 'Telecaller', code: 'DZ-DEV-102', managerCode: 'DZ-DEV-006', legacyEmails: ['telecaller@dreamz.local'] },
  { name: 'Deepak Yadav', role: 'Employee', department: 'Immigration', designation: 'Visa Officer', code: 'DZ-DEV-103', managerCode: 'DZ-DEV-005', legacyEmails: ['immigration@dreamz.local'] },
  { name: 'Anjali Mehta', role: 'Employee', department: 'Language Academy', designation: 'IELTS Trainer', code: 'DZ-DEV-104', managerCode: 'DZ-DEV-005', legacyEmails: ['academy@dreamz.local'] },
  { name: 'Neha Kapoor', role: 'Employee', department: 'MBBS Abroad', designation: 'MBBS Counsellor', code: 'DZ-DEV-105', managerCode: 'DZ-DEV-005', legacyEmails: ['mbbs@dreamz.local'] },
  { name: 'Karan Choudhary', role: 'Employee', department: 'Education', designation: 'Admissions Counsellor', code: 'DZ-DEV-106', managerCode: 'DZ-DEV-005', legacyEmails: ['education@dreamz.local'] },
  { name: 'Simran Kaur', role: 'Employee', department: 'Marketing', designation: 'Marketing Executive', code: 'DZ-DEV-107', managerCode: 'DZ-DEV-003', legacyEmails: ['marketing@dreamz.local'] },
  { name: 'Arjun Nair', role: 'Employee', department: 'IT & Automation', designation: 'Automation Engineer', code: 'DZ-DEV-108', managerCode: 'DZ-DEV-003', legacyEmails: ['it@dreamz.local'] },
  { name: 'Kavita Rani', role: 'Employee', department: 'Foundation', designation: 'Programme Officer', code: 'DZ-DEV-109', managerCode: 'DZ-DEV-005', legacyEmails: ['foundation@dreamz.local'] },
  { name: 'Rakesh Dalal', role: 'Employee', department: 'Infra Solutions', designation: 'Projects Coordinator', code: 'DZ-DEV-110', managerCode: 'DZ-DEV-005', legacyEmails: ['infra@dreamz.local'] },
] as DemoAccountBase[]).map((a) => ({ ...a, email: employeeEmailFromName(a.name) }));

function argValue(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : undefined;
}

function assertLocalDatabase() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to run: dev-accounts is for local development only (NODE_ENV=production). Use "npm run users:onboard" on a server.');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL || '';
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    /* handled below */
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    console.error(`Refusing to run: DATABASE_URL host "${host || '(none)'}" is not local. Dev accounts with a known password must never be created on a remote/live database.`);
    process.exit(1);
  }
}

/** Find the user row that already represents this demo person, even if they still carry an old role-style email. */
async function findExistingUser(a: DemoAccount) {
  const byNewEmail = await prisma.user.findUnique({ where: { email: a.email }, select: { id: true, email: true } });
  if (byNewEmail) return byNewEmail;

  for (const legacy of a.legacyEmails || []) {
    const byLegacy = await prisma.user.findUnique({ where: { email: legacy }, select: { id: true, email: true } });
    if (byLegacy) return byLegacy;
  }

  // Stable key: the Employee record with this employee code (links survive any email change).
  const emp = await prisma.employee.findFirst({ where: { employeeCode: a.code }, select: { userId: true, email: true } });
  if (emp?.userId) {
    const byUser = await prisma.user.findUnique({ where: { id: emp.userId }, select: { id: true, email: true } });
    if (byUser) return byUser;
  }
  if (emp?.email) {
    const byEmpEmail = await prisma.user.findUnique({ where: { email: emp.email }, select: { id: true, email: true } });
    if (byEmpEmail) return byEmpEmail;
  }
  return null;
}

async function main() {
  assertLocalDatabase();

  const password = argValue('password') || DEFAULT_PASSWORD;
  const problem = passwordPolicyError(password);
  if (problem) {
    console.error(`Refusing to run: password does not meet the policy (${problem}).`);
    process.exit(1);
  }

  // Sanity: every account must use an approved role and department, and a name-based email.
  for (const a of ACCOUNTS) {
    if (!isApprovedRole(a.role)) throw new Error(`Account ${a.email} has unapproved role ${a.role}`);
    if (!isApprovedDepartment(a.department)) throw new Error(`Account ${a.email} has unapproved department ${a.department}`);
    if (!a.email.endsWith('@dreams.local')) throw new Error(`Account name "${a.name}" did not produce a name-based @dreams.local email`);
  }

  // Make sure the role rows + permission bundles exist before assigning anyone to them.
  const roles = await prisma.role.findMany({ where: { name: { in: ACCOUNTS.map((a) => a.role) } }, include: { permissions: { include: { permission: true } } } });
  const missingRoles = Array.from(new Set(ACCOUNTS.map((a) => a.role))).filter((r) => !roles.some((x) => x.name === r));
  if (missingRoles.length) {
    console.error(`Role(s) missing in the database: ${missingRoles.join(', ')}. Run "npm run roles:sync" first.`);
    process.exit(1);
  }
  const roleByName = new Map(roles.map((r) => [r.name, r]));

  const org = await prisma.organizationUnit.upsert({ where: { id: 'org-main' }, update: {}, create: { id: 'org-main', name: 'Dreamz Power Rohtak', type: 'BRANCH' } });

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const summary: { email: string; name: string; role: string; department: string; designation: string; created: boolean; renamedFrom?: string }[] = [];
  const userIdByCode = new Map<string, string>();

  // Pass 1: users, roles and employee rows (without manager links yet).
  for (const a of ACCOUNTS) {
    const existing = await findExistingUser(a);
    let renamedFrom: string | undefined;

    let user: { id: string; email: string };
    if (existing) {
      // Rename in place when the account still has an old role-style address: same user id → roles,
      // owned records, audit history, tasks and employee links all stay attached.
      if (existing.email !== a.email) renamedFrom = existing.email;
      user = await prisma.user.update({
        where: { id: existing.id },
        data: { email: a.email, name: a.name, passwordHash, status: 'ACTIVE', mustChangePassword: false, passwordChangedAt: new Date(), deletedAt: null, orgUnitId: org.id },
        select: { id: true, email: true },
      });
    } else {
      user = await prisma.user.create({
        data: { email: a.email, name: a.name, passwordHash, status: 'ACTIVE', mustChangePassword: false, passwordChangedAt: new Date(), orgUnitId: org.id },
        select: { id: true, email: true },
      });
    }
    userIdByCode.set(a.code, user.id);

    // Assign exactly the approved role for this demo account (replaces legacy seed roles such as "Counsellor").
    await prisma.$transaction([
      prisma.userRole.deleteMany({ where: { userId: user.id } }),
      prisma.userRole.create({ data: { userId: user.id, roleId: roleByName.get(a.role)!.id } }),
    ]);

    // Find the person's existing Employee row by stable code first, then by the user link (Employee.userId is unique),
    // then by email — so renaming an account never creates a duplicate employee.
    const existingEmp =
      (await prisma.employee.findUnique({ where: { employeeCode: a.code }, select: { id: true } }).catch(() => null)) ||
      (await prisma.employee.findFirst({ where: { userId: user.id }, select: { id: true } })) ||
      (await prisma.employee.findFirst({ where: { email: a.email }, orderBy: { createdAt: 'asc' }, select: { id: true } }));
    const names = a.name.split(/\s+/);
    const empData = {
      userId: user.id,
      firstName: names[0],
      lastName: names.slice(1).join(' ') || null,
      email: a.email,
      department: a.department,
      designation: a.designation,
      status: 'ACTIVE',
      orgUnitId: org.id,
      deletedAt: null as Date | null,
    };
    if (existingEmp) {
      await prisma.employee.update({ where: { id: existingEmp.id }, data: empData });
    } else {
      await prisma.employee.create({ data: { ...empData, employeeCode: a.code, joinDate: new Date('2025-01-06') } });
    }

    summary.push({ email: a.email, name: a.name, role: a.role, department: a.department, designation: a.designation, created: !existing, renamedFrom });
  }

  // Pass 2: manager links (Employee.managerId -> manager's Employee row) keyed by employee code, so renames never break them.
  for (const a of ACCOUNTS) {
    if (!a.managerCode) continue;
    const self = await prisma.employee.findUnique({ where: { employeeCode: a.code }, select: { id: true } });
    const manager = await prisma.employee.findUnique({ where: { employeeCode: a.managerCode }, select: { id: true } });
    if (self && manager && self.id !== manager.id) {
      await prisma.employee.update({ where: { id: self.id }, data: { managerId: manager.id } });
    }
  }

  // Report (no hashes printed).
  console.log('Local development accounts are ready.\n');
  console.log('  PASSWORD (all local accounts): ' + password + '\n');
  const w = Math.max(...summary.map((s) => s.email.length));
  for (const s of summary) {
    const note = s.renamedFrom ? `  [renamed from ${s.renamedFrom}]` : s.created ? '  [created]' : '';
    console.log(`  ${s.email.padEnd(w)}  ${s.name.padEnd(17)}  ${s.role.padEnd(18)}  ${s.department} — ${s.designation}${note}`);
  }
  console.log('\nEmails follow firstname.lastname@dreams.local. All accounts are active, have mustChangePassword=false and exactly one approved role.');
  console.log('Sign in at /login with your name-based email. Production onboarding uses "npm run users:onboard" instead (temporary password + forced change).');
}

main()
  .catch((e) => {
    console.error('Dev accounts failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
