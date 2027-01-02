import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireAdminRole, canAssignRole, canGrantPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { generateTemporaryPassword } from '@/lib/password';
import { DEPARTMENTS } from '@/lib/org';
import { staffEmailFromName, uniqueStaffEmail, STAFF_EMAIL_DOMAIN } from '@/lib/employee-email';

export const dynamic = 'force-dynamic';

/**
 * Bulk staff creation for the Super Admin (Settings → People & access → "Add staff from a list").
 *
 * One person per line, fields separated by "|" (a pasted spreadsheet row with tabs also works):
 *   Full name | Designation | Department | Roles (comma separated) | Extra permissions (comma separated) | Reports to
 * Only the full name is required. The email is the first name at the staff domain (firstname@dreamz.local);
 * a person whose address already exists is skipped, never duplicated, so the same list can be pasted twice safely.
 * The whole list is validated before anything is created; temporary passwords are returned once and never stored.
 */
const schema = z.object({
  text: z.string().min(1).max(20000),
});

const MAX_STAFF_PER_BATCH = 50;
const EMPTY_TOKENS = new Set(['', '-', '—', 'none', 'n/a', 'na']);

type ParsedRow = {
  line: number;
  name: string;
  designation: string | null;
  department: string | null;
  roles: string[];
  permissions: string[];
  reportsTo: string | null;
};

function splitList(value: string): string[] {
  if (EMPTY_TOKENS.has(value.trim().toLowerCase())) return [];
  return Array.from(new Set(value.split(',').map((x) => x.trim()).filter((x) => x && !EMPTY_TOKENS.has(x.toLowerCase()))));
}

function personName(p: { firstName: string; lastName?: string | null }): string {
  return [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireAdminRole();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `admin-user-bulk:${actor.id}`), limit: 10, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json().catch(() => null);
    const parsedBody = schema.safeParse(body);
    if (!parsedBody.success) return bad('Paste at least one staff line.', 400);

    const rawLines = parsedBody.data.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    if (rawLines.length === 0) return bad('Paste at least one staff line.', 400);
    if (rawLines.length > MAX_STAFF_PER_BATCH) return bad(`Add at most ${MAX_STAFF_PER_BATCH} staff at a time.`, 400);

    const rows: ParsedRow[] = [];
    const errors: { line: string; error: string }[] = [];

    rawLines.forEach((raw, i) => {
      const parts = (raw.includes('|') ? raw.split('|') : raw.split('\t')).map((p) => p.trim());
      if (parts.length > 6) {
        errors.push({ line: raw, error: 'Too many fields — use: Full name | Designation | Department | Roles | Extra permissions | Reports to' });
        return;
      }
      const [name, designation, department, rolesRaw, permsRaw, reportsToRaw] = parts;
      if (!name || name.length < 2) { errors.push({ line: raw, error: 'A full name is required in the first field.' }); return; }
      if (name.length > 120) { errors.push({ line: raw, error: 'The name is too long (max 120 characters).' }); return; }
      const dept = (department || '').trim();
      if (dept && !(DEPARTMENTS as readonly string[]).includes(dept)) {
        errors.push({ line: raw, error: `Unknown department "${dept}". Use one of: ${DEPARTMENTS.join(', ')}` });
        return;
      }
      const roles = splitList(rolesRaw || '');
      if (roles.length === 0) { errors.push({ line: raw, error: 'Choose at least one role in the Roles field (comma separated).' }); return; }
      rows.push({
        line: i + 1,
        name,
        designation: (designation || '').trim() || null,
        department: dept || null,
        roles,
        permissions: splitList(permsRaw || ''),
        reportsTo: (reportsToRaw || '').trim() || null,
      });
    });

    // Duplicate names in one paste would fight over the same first-name email — ask for one line per person.
    const seenNames = new Map<string, number>();
    for (const r of rows) {
      const key = r.name.toLowerCase().replace(/\s+/g, ' ');
      if (seenNames.has(key)) errors.push({ line: String(r.line), error: `"${r.name}" appears more than once in the list.` });
      else seenNames.set(key, r.line);
    }

    const [dbRoles, dbPermissions, existingEmployees] = await Promise.all([
      prisma.role.findMany({ select: { id: true, name: true } }),
      prisma.permission.findMany({ select: { id: true, key: true } }),
      prisma.employee.findMany({ where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true } }),
    ]);
    const roleByName = new Map(dbRoles.map((r) => [r.name, r]));
    const permByKey = new Map(dbPermissions.map((p) => [p.key, p]));
    const employeeNameSet = new Set(existingEmployees.map(personName).map((n) => n.toLowerCase().replace(/\s+/g, ' ')));

    for (const r of rows) {
      const missingRoles = r.roles.filter((n) => !roleByName.has(n));
      if (missingRoles.length) { errors.push({ line: String(r.line), error: `Unknown role(s): ${missingRoles.join(', ')}` }); continue; }
      const forbiddenRoles = r.roles.filter((n) => !canAssignRole(actor, n));
      if (forbiddenRoles.length) { errors.push({ line: String(r.line), error: `Only a Super Admin can assign the role: ${forbiddenRoles.join(', ')}` }); continue; }
      const missingPerms = r.permissions.filter((k) => !permByKey.has(k));
      if (missingPerms.length) { errors.push({ line: String(r.line), error: `Unknown permission(s): ${missingPerms.join(', ')} — run the role sync first.` }); continue; }
      const forbiddenPerms = r.permissions.filter((k) => !canGrantPermission(actor, k));
      if (forbiddenPerms.length) { errors.push({ line: String(r.line), error: `Only a Super Admin can grant: ${forbiddenPerms.join(', ')}` }); continue; }
      if (r.reportsTo) {
        const reportsTo = r.reportsTo;
        const self = sameName(reportsTo, r.name);
        const known = employeeNameSet.has(reportsTo.toLowerCase().replace(/\s+/g, ' ')) || rows.some((o) => sameName(o.name, reportsTo));
        if (self) errors.push({ line: String(r.line), error: 'A person cannot report to themselves.' });
        else if (!known) errors.push({ line: String(r.line), error: `Reports-to "${reportsTo}" does not match anyone in this list or an active employee.` });
      }
    }

    if (errors.length > 0) {
      return bad(`Nothing was created — fix ${errors.length === 1 ? 'this line' : `these ${errors.length} lines`} and try again.`, 400, { errors });
    }

    type CreatedRow = { name: string; email: string; roles: string[]; temporaryPassword: string; employeeId: string; reportsTo: string | null };
    const created: CreatedRow[] = [];
    const skipped: { name: string; email: string; reason: string }[] = [];
    const failed: { name: string; error: string }[] = [];

    const makeHash = async (password: string) => bcrypt.hash(password, 12);

    for (const r of rows) {
      const derived = staffEmailFromName(r.name);
      if (!derived) { failed.push({ name: r.name, error: 'The name needs at least one letter to build an email address.' }); continue; }
      // Same person pasted again: skip instead of creating "name2", so the list can be submitted twice safely.
      // A different person who happens to share the first name gets the next free address (priya2@dreamz.local).
      const holder = await prisma.user.findUnique({ where: { email: derived }, select: { id: true, name: true } });
      if (holder && sameName(holder.name, r.name)) {
        skipped.push({ name: r.name, email: derived, reason: 'This account already exists — skipped.' });
        continue;
      }
      const email = holder
        ? await uniqueStaffEmail(r.name, async (candidate) => !!(await prisma.user.findUnique({ where: { email: candidate }, select: { id: true } })))
        : derived;

      const tempPassword = generateTemporaryPassword(16);
      const passwordHash = await makeHash(tempPassword);
      const nameParts = r.name.split(/\s+/);
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(' ') || undefined;
      try {
        const result = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              name: r.name, email, passwordHash, status: 'ACTIVE', mustChangePassword: true,
              roles: { create: r.roles.map((rn) => ({ roleId: roleByName.get(rn)!.id })) },
              ...(r.permissions.length ? { permissions: { create: r.permissions.map((k) => ({ permissionId: permByKey.get(k)!.id, grantedById: actor.id })) } } : {}),
            },
            select: { id: true },
          });
          const employee = await tx.employee.create({
            data: { userId: user.id, firstName, lastName, email, department: r.department, designation: r.designation, status: 'ACTIVE' },
            select: { id: true },
          });
          return { user, employee };
        });
        created.push({ name: r.name, email, roles: r.roles, temporaryPassword: tempPassword, employeeId: result.employee.id, reportsTo: r.reportsTo });
        await auditLog({
          actorId: actor.id, action: 'CREATE_USER', entityType: 'User', entityId: result.user.id,
          summary: `Created user ${email} (${r.name}) with roles ${r.roles.join(', ')} from a staff list${r.permissions.length ? `, extra permissions ${r.permissions.join(', ')}` : ''}`,
          after: { email, name: r.name, roles: r.roles, department: r.department, designation: r.designation, directPermissions: r.permissions, source: 'bulk' },
        }).catch(() => null);
      } catch (e) {
        console.error('bulk staff create failed', r.name, e);
        failed.push({ name: r.name, error: 'Could not create this account (database error). Nothing else was affected.' });
      }
    }

    // Second pass: reporting lines (managers may themselves have been created a moment ago in this batch).
    const warnings: string[] = [];
    const byName = new Map<string, string>();
    for (const c of created) byName.set(c.name.toLowerCase().replace(/\s+/g, ' '), c.employeeId);
    const freshEmployees = await prisma.employee.findMany({ where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true, firstName: true, lastName: true } });
    for (const e of freshEmployees) {
      const key = personName(e).toLowerCase().replace(/\s+/g, ' ');
      if (!byName.has(key)) byName.set(key, e.id);
    }
    for (const c of created) {
      if (!c.reportsTo) continue;
      const managerId = byName.get(c.reportsTo.toLowerCase().replace(/\s+/g, ' '));
      if (!managerId || managerId === c.employeeId) { warnings.push(`${c.name}: manager "${c.reportsTo}" was not set.`); continue; }
      try {
        await prisma.employee.update({ where: { id: c.employeeId }, data: { managerId } });
      } catch {
        warnings.push(`${c.name}: manager "${c.reportsTo}" was not set.`);
      }
    }

    return ok({
      created: created.map((c) => ({ name: c.name, email: c.email, roles: c.roles, temporaryPassword: c.temporaryPassword })),
      skipped,
      failed,
      warnings,
      emailDomain: STAFF_EMAIL_DOMAIN,
    });
  } catch (e) { return handleApiError(e); }
}
