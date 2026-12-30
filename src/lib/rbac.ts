import { getServerSession } from 'next-auth';
import { authOptions } from './auth';
import { prisma } from './prisma';
import {
  ADMIN_ROLES, FINANCE_APPROVER_ROLES, HR_ADMIN_ROLES,
  SUPER_ADMIN_ROLE, SUPER_ADMIN_ONLY_PERMISSIONS, SUPER_ADMIN_ONLY_ROLES,
} from './org';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  roles: string[];
  permissions: string[];
  /** Permissions granted to this user directly (not via a role). */
  directPermissions?: string[];
  mustChangePassword?: boolean;
  orgUnitId?: string | null;
};

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await getServerSession(authOptions);
  return (session?.user as SessionUser) ?? null;
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new Error('UNAUTHORIZED');
  if ((user as SessionUser).mustChangePassword) throw new Error('PASSWORD_CHANGE_REQUIRED');
  return user;
}

export function hasPermission(user: SessionUser, permission: string) {
  if (user.roles.includes('Super Admin')) return true;
  if (user.permissions.includes(permission)) return true;
  // allow wildcard prefix e.g. crm.*
  const [scope] = permission.split('.');
  return user.permissions.includes(`${scope}.*`) || user.permissions.includes('*');
}

/**
 * Org-wide operational manager scope (CRM/cases visibility).
 * NOTE: being a "manager" here does NOT grant financial approval — see isFinanceApprover().
 */
export function isManagerRole(user: SessionUser) {
  return user.roles.some(r => ['Super Admin', 'MD', 'CEO', 'Operations Manager', 'Department Head', 'HR Manager', 'Finance'].includes(r));
}

/** Owner policy: every financial movement needs MD or CEO approval (Super Admin = owner break-glass). */
export function isFinanceApprover(user: SessionUser) {
  return user.roles.some(r => FINANCE_APPROVER_ROLES.includes(r));
}

/** The owner (Super Admin) account — strictly above MD and CEO. */
export function isSuperAdmin(user: SessionUser) {
  return (user.roles || []).includes(SUPER_ADMIN_ROLE);
}

/** User/role/permission administration (role assignment, password resets). */
export function isAdminRole(user: SessionUser) {
  return (user.roles || []).some(r => ADMIN_ROLES.includes(r));
}

/**
 * May this actor administer user/role/permission settings?
 * Super Admin, MD and CEO by role; anyone else only if a Super Admin granted them `admin.*` directly.
 */
export function canAdministerUsers(user: SessionUser) {
  return isAdminRole(user) || hasPermission(user, 'admin.*');
}

/**
 * May `actor` edit/reset/change permissions of `target`?
 * - Super Admin: everyone.
 * - MD / CEO (or an `admin.*` grantee): everyone EXCEPT a Super Admin account.
 * - Anyone else: nobody.
 */
export function canManageUser(actor: SessionUser, target: { roles: string[] }) {
  if (isSuperAdmin(actor)) return true;
  if (!canAdministerUsers(actor)) return false;
  return !target.roles.includes(SUPER_ADMIN_ROLE);
}

/** Guard rail for per-user permission grants: `*` and `admin.*` are handed out by a Super Admin only. */
export function canGrantPermission(actor: SessionUser, permissionKey: string) {
  if (isSuperAdmin(actor)) return true;
  if (!canAdministerUsers(actor)) return false;
  return !SUPER_ADMIN_ONLY_PERMISSIONS.includes(permissionKey);
}

/** Guard rail for role assignment: only a Super Admin may grant or remove the Super Admin role. */
export function canAssignRole(actor: SessionUser, roleName: string) {
  if (isSuperAdmin(actor)) return true;
  if (!canAdministerUsers(actor)) return false;
  return !SUPER_ADMIN_ONLY_ROLES.includes(roleName);
}

/** HR administration across all employees (employee records, policy, payroll drafts). */
export function isHrAdmin(user: SessionUser) {
  return user.roles.some(r => HR_ADMIN_ROLES.includes(r));
}

export function isTeamLeader(user: SessionUser) {
  return user.roles.includes('Team Leader');
}

/** Who may hand a lead/case to another employee: org managers plus Team Leaders. */
export function canAssignWork(user: SessionUser) {
  return isManagerRole(user) || isTeamLeader(user);
}

export function canAccessOwnedRecord(user: SessionUser, ownerId?: string | null) {
  if (isManagerRole(user)) return true;
  if (!ownerId) return true; // unassigned records can be handled by permitted staff
  return ownerId === user.id;
}

export function assertRecordAccess(user: SessionUser, ownerId?: string | null) {
  if (!canAccessOwnedRecord(user, ownerId)) throw new Error('FORBIDDEN');
}

export function ownedWhere(user: SessionUser) {
  if (isManagerRole(user)) return {};
  return { OR: [{ ownerId: user.id }, { ownerId: null }] };
}

/** The Employee row linked to the signed-in user (self-service anchor). */
export async function getSelfEmployee(user: SessionUser) {
  return prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true, department: true, managerId: true, firstName: true, lastName: true } });
}

/**
 * Employee ids a user may read in HRMS modules.
 * - null  => unrestricted (HR admins)
 * - array => only these employee ids (self, plus team/department for Team Leaders)
 */
export async function scopedEmployeeIds(user: SessionUser): Promise<string[] | null> {
  if (isHrAdmin(user)) return null;
  const self = await getSelfEmployee(user);
  if (!self) return [];
  if (isTeamLeader(user)) {
    const team = await prisma.employee.findMany({
      where: { deletedAt: null, OR: [{ managerId: self.id }, ...(self.department ? [{ department: self.department }] : [])] },
      select: { id: true },
    });
    return Array.from(new Set([self.id, ...team.map(e => e.id)]));
  }
  return [self.id];
}

/** Whether the user may act on the given employee (self, team/department or HR admin). */
export async function canManageEmployee(user: SessionUser, employeeId: string, opts: { allowSelf?: boolean } = { allowSelf: true }) {
  if (isHrAdmin(user)) return true;
  const ids = await scopedEmployeeIds(user);
  if (ids === null) return true;
  if (!ids.includes(employeeId)) return false;
  if (!opts.allowSelf) {
    const self = await getSelfEmployee(user);
    return !!self && self.id !== employeeId && ids.includes(employeeId);
  }
  return true;
}

/**
 * CRM ownership scope. Team Leaders see their team's (and department's) leads/cases plus unassigned;
 * other staff see own + unassigned; org-wide managers see all.
 */
export async function crmScopeWhere(user: SessionUser): Promise<Record<string, unknown>> {
  if (isManagerRole(user)) return {};
  if (isTeamLeader(user)) {
    const self = await getSelfEmployee(user);
    if (self) {
      const team = await prisma.employee.findMany({
        where: { deletedAt: null, userId: { not: null }, OR: [{ managerId: self.id }, ...(self.department ? [{ department: self.department }] : [])] },
        select: { userId: true },
      });
      const ids = Array.from(new Set([user.id, ...team.map(t => t.userId).filter((x): x is string => !!x)]));
      return { OR: [{ ownerId: { in: ids } }, { ownerId: null }] };
    }
  }
  return { OR: [{ ownerId: user.id }, { ownerId: null }] };
}

/** Record-level CRM access check that understands team scope (async, DB-backed for Team Leaders). */
export async function canAccessCrmRecord(user: SessionUser, ownerId?: string | null) {
  if (isManagerRole(user)) return true;
  if (!ownerId) return true;
  if (ownerId === user.id) return true;
  if (isTeamLeader(user)) {
    const self = await getSelfEmployee(user);
    if (!self) return false;
    const team = await prisma.employee.findMany({
      where: { deletedAt: null, userId: ownerId, OR: [{ managerId: self.id }, ...(self.department ? [{ department: self.department }] : [])] },
      select: { id: true },
    });
    return team.length > 0;
  }
  return false;
}

export async function assertCrmRecordAccess(user: SessionUser, ownerId?: string | null) {
  if (!(await canAccessCrmRecord(user, ownerId))) throw new Error('FORBIDDEN');
}

// ---------------------------------------------------------------------------
// Lead Sheets: Excel/CSV uploads whose rows become leads. A sheet (and every lead
// imported from it) is visible ONLY to the Super Admin and the individual people
// the Super Admin ticks for that sheet. Role bundles never unlock sheet leads.
// ---------------------------------------------------------------------------

/** Ids of live lead sheets this user was personally granted access to. */
export async function accessibleSheetIds(user: SessionUser): Promise<string[]> {
  if (isSuperAdmin(user)) return [];
  const grants = await prisma.leadSheetAccess.findMany({
    where: { userId: user.id, sheet: { deletedAt: null } },
    select: { sheetId: true },
  });
  return grants.map((g) => g.sheetId);
}

/**
 * Lead visibility scope:
 * - Super Admin: every lead.
 * - Lead imported from a sheet (`sheetId` set): only that sheet's individual grantees
 *   (plus Super Admin) — even MD/CEO/Team Leaders cannot see it without a grant.
 * - Any other lead: the normal CRM ownership/team scope (crmScopeWhere).
 */
export async function leadScopeWhere(user: SessionUser): Promise<Record<string, unknown>> {
  if (isSuperAdmin(user)) return {};
  const base = (await crmScopeWhere(user)) as Record<string, unknown>;
  const nonSheet = Object.keys(base).length === 0 ? { sheetId: null } : { AND: [{ sheetId: null }, base] };
  const sheetIds = await accessibleSheetIds(user);
  if (sheetIds.length === 0) return nonSheet;
  return { OR: [nonSheet, { sheetId: { in: sheetIds } }] };
}

/** Record-level lead access that understands both team scope and per-person sheet grants. */
export async function canAccessLead(user: SessionUser, lead: { ownerId?: string | null; sheetId?: string | null }): Promise<boolean> {
  if (isSuperAdmin(user)) return true;
  if (lead.sheetId) {
    const grant = await prisma.leadSheetAccess.findFirst({
      where: { sheetId: lead.sheetId, userId: user.id, sheet: { deletedAt: null } },
      select: { id: true },
    });
    return !!grant;
  }
  return canAccessCrmRecord(user, lead.ownerId);
}

export async function assertLeadAccess(user: SessionUser, lead: { ownerId?: string | null; sheetId?: string | null }) {
  if (!(await canAccessLead(user, lead))) throw new Error('FORBIDDEN');
}

export async function requirePermission(permission: string) {
  const user = await requireUser();
  if (!hasPermission(user, permission)) throw new Error('FORBIDDEN');
  return user;
}

/** Require an org-wide finance approver (MD / CEO / Super Admin). */
export async function requireFinanceApprover() {
  const user = await requireUser();
  if (!isFinanceApprover(user)) throw new Error('FORBIDDEN');
  return user;
}

/** Require a user/role administrator (Super Admin / MD / CEO, or a direct `admin.*` grantee). */
export async function requireAdminRole() {
  const user = await requireUser();
  if (!canAdministerUsers(user)) throw new Error('FORBIDDEN');
  return user;
}

/** Legal & compliance vault access: Super Admin, `admin.*` holders, or anyone granted `legal.*`. */
export function canAccessLegal(user: SessionUser) {
  return isSuperAdmin(user) || hasPermission(user, 'admin.*') || hasPermission(user, 'legal.*');
}

export async function requireLegalAccess() {
  const user = await requireUser();
  if (!canAccessLegal(user)) throw new Error('FORBIDDEN');
  return user;
}

/** Require the owner account (Super Admin). Used for actions MD/CEO must never take. */
export async function requireSuperAdmin() {
  const user = await requireUser();
  if (!isSuperAdmin(user)) throw new Error('FORBIDDEN');
  return user;
}

/**
 * Effective access for sign-in and the admin directory:
 * role permissions ∪ per-user direct grants. Direct grants never remove role permissions.
 */
export async function getUserWithAccess(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
      permissions: { include: { permission: true } },
    },
  });
  if (!user) return null;
  const roles = user.roles.map((r) => r.role.name);
  const fromRoles = user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key));
  const directPermissions = Array.from(new Set(user.permissions.map((p) => p.permission.key)));
  const permissions = Array.from(new Set([...fromRoles, ...directPermissions]));
  return {
    id: user.id, email: user.email, name: user.name, roles, permissions, directPermissions,
    mustChangePassword: !!user.mustChangePassword, orgUnitId: user.orgUnitId ?? null,
    status: user.status, deletedAt: user.deletedAt,
  };
}
