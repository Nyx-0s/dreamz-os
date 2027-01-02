/**
 * Secure employee onboarding CLI.
 *
 *   npm run users:onboard -- --name "Priya Sharma" \
 *     --role Employee --department "Sales & Counselling" [--designation "Counsellor"] \
 *     [--phone 98xxxxxxxx] [--manager-email pooja.malik@dreams.local] [--employee-code DP-014]
 *
 * - Email policy: the login is the person's own name — firstname.lastname@dreams.local. Leave --email
 *   out and it is derived from --name (a numeric suffix is added if two people share a name).
 *   Passing --email is only for an explicit override.
 * - Generates a random temporary password (never hardcoded, never logged to audit).
 * - Stores only a bcrypt hash (cost 12) and sets mustChangePassword = true so the
 *   employee is forced to choose their own password at first sign-in.
 * - Prints the temporary password ONCE to stdout so the admin can hand it over
 *   in person / via an approved channel. It is not stored anywhere in plaintext.
 */
import { loadEnvFile } from './lib/env';
loadEnvFile();

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { APPROVED_ROLES, DEPARTMENTS, ROLE_PERMISSIONS, isApprovedDepartment, isApprovedRole } from '../src/lib/org';
import { generateTemporaryPassword, passwordPolicyError, PASSWORD_MIN_LENGTH } from '../src/lib/password';
import { employeeEmailFromName, uniqueEmployeeEmail } from '../src/lib/employee-email';

const prisma = new PrismaClient();
const BCRYPT_COST = 12;

function parseArgs(argv: string[]) {
  const out: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    const value = next && !next.startsWith('--') ? (i++, next) : 'true';
    (out[key] ||= []).push(value);
  }
  return out;
}

function usage(msg?: string): never {
  if (msg) console.error(`Error: ${msg}\n`);
  console.error('Usage: npm run users:onboard -- --name "<full name>" --role <role> [--role <role>...]');
  console.error('       --department "<department>" [--designation "<title>"] [--phone <phone>]');
  console.error('       [--manager-email <email>] [--employee-code <code>] [--password-length 16]');
  console.error('       [--email <address>]   (optional; default is the person\'s name: firstname.lastname@dreams.local)');
  console.error(`\nApproved roles: ${APPROVED_ROLES.join(', ')}`);
  console.error(`Departments: ${DEPARTMENTS.join(', ')}`);
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const typedEmail = (args.email?.[0] || '').trim().toLowerCase();
  const name = (args.name?.[0] || '').trim();
  const roles = (args.role || []).map((r) => r.trim()).filter(Boolean);
  const department = (args.department?.[0] || '').trim();
  const designation = (args.designation?.[0] || '').trim();
  const phone = (args.phone?.[0] || '').trim();
  const managerEmail = (args['manager-email']?.[0] || '').trim().toLowerCase();
  const employeeCode = (args['employee-code']?.[0] || '').trim();
  const passwordLength = Number(args['password-length']?.[0] || 16);

  if (!name || name.length < 2) usage('--name is required');
  // Email policy: default to the person's own name (firstname.lastname@dreams.local); --email is an override only.
  let email = typedEmail;
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) usage('--email is not a valid address');
  } else {
    if (!employeeEmailFromName(name)) usage('--name must contain at least one letter or digit to build the email');
    email = await uniqueEmployeeEmail(name, async (candidate) => !!(await prisma.user.findUnique({ where: { email: candidate }, select: { id: true } })));
  }
  if (roles.length === 0) usage('At least one --role is required');
  const badRole = roles.find((r) => !isApprovedRole(r));
  if (badRole) usage(`Unknown role "${badRole}". Use an approved role.`);
  if (!department) usage('--department is required');
  if (!isApprovedDepartment(department)) usage(`Unknown department "${department}".`);
  if (!Number.isFinite(passwordLength) || passwordLength < PASSWORD_MIN_LENGTH || passwordLength > 64) usage(`--password-length must be between ${PASSWORD_MIN_LENGTH} and 64`);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) usage(`A user with email ${email} already exists (id ${existing.id}). Use Settings → Users & Roles or the reset-password flow instead.`);

  const roleRows = await prisma.role.findMany({ where: { name: { in: roles } } });
  const missingRoles = roles.filter((r) => !roleRows.some((x) => x.name === r));
  if (missingRoles.length) {
    usage(`Role(s) not provisioned in the database: ${missingRoles.join(', ')}. Run "npm run roles:sync" first.`);
  }

  // Verify the permission bundles are present too, so the new user is not created without access.
  const rolePerms = await prisma.rolePermission.findMany({ where: { roleId: { in: roleRows.map((r) => r.id) } }, include: { permission: true } });
  for (const role of roles) {
    const row = roleRows.find((r) => r.name === role)!;
    const have = new Set(rolePerms.filter((rp) => rp.roleId === row.id).map((rp) => rp.permission.key));
    const missing = ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS].filter((k) => !have.has(k));
    if (missing.length) {
      console.warn(`Warning: role "${role}" is missing ${missing.length} permission grant(s): ${missing.join(', ')}. Run "npm run roles:sync" to top them up.`);
    }
  }

  let managerId: string | undefined;
  if (managerEmail) {
    const mgrUser = await prisma.user.findUnique({ where: { email: managerEmail }, include: { employee: true } });
    if (!mgrUser?.employee) usage(`Manager with email ${managerEmail} has no employee record.`);
    managerId = mgrUser.employee.id;
  }
  if (employeeCode) {
    const codeTaken = await prisma.employee.findUnique({ where: { employeeCode } });
    if (codeTaken) usage(`Employee code ${employeeCode} is already in use.`);
  }

  // Generate a temporary password and sanity-check it against the shared policy.
  let tempPassword = generateTemporaryPassword(passwordLength);
  for (let i = 0; i < 3 && passwordPolicyError(tempPassword); i++) tempPassword = generateTemporaryPassword(passwordLength);
  if (passwordPolicyError(tempPassword)) throw new Error('Could not generate a policy-compliant temporary password');

  const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_COST);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        name,
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: null,
        status: 'ACTIVE',
        roles: { create: roleRows.map((r) => ({ roleId: r.id })) },
      },
      select: { id: true, email: true, name: true },
    });
    const employee = await tx.employee.create({
      data: {
        userId: user.id,
        employeeCode: employeeCode || null,
        firstName: name.split(/\s+/)[0],
        lastName: name.split(/\s+/).slice(1).join(' ') || null,
        email,
        phone: phone || null,
        department,
        designation: designation || null,
        managerId: managerId || null,
        status: 'ACTIVE',
      },
      select: { id: true, department: true, designation: true },
    });
    return { user, employee };
  });

  console.log('Employee onboarded.');
  console.log(`  User ID:        ${created.user.id}`);
  console.log(`  Employee ID:    ${created.employee.id}`);
  console.log(`  Name / Email:   ${created.user.name} <${created.user.email}>`);
  console.log(`  Roles:          ${roles.join(', ')}`);
  console.log(`  Department:     ${created.employee.department}${created.employee.designation ? ` / ${created.employee.designation}` : ''}`);
  console.log('  Password state: temporary password issued; user must change it at first sign-in.');
  console.log('');
  console.log('  Temporary password (shown once — share privately, never in chat/email threads):');
  console.log(`    ${tempPassword}`);
  console.log('');
  console.log('  Sign-in URL: /login → user is redirected to /change-password before any other page.');
}

main()
  .catch((e) => {
    console.error('Onboarding failed:', e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
