import { describe, it, expect } from 'vitest';
import { resolveView, isLeadershipView, canAssignTasksToAnyone, VIEW_TITLES } from './dashboard-view';
import { canManageUser, canGrantPermission, canAssignRole, isSuperAdmin, hasPermission, type SessionUser } from './rbac';

const base: SessionUser = { id: 'u1', email: 'person@dreams.local', name: 'Person', roles: [], permissions: [] };

describe('dashboard views', () => {
  it('Super Admin (the owner) gets the admin command-centre view', () => {
    expect(resolveView({ ...base, roles: ['Super Admin'], permissions: ['*'] })).toBe('admin');
    expect(VIEW_TITLES.admin.title).toMatch(/Super Admin/i);
  });

  it('MD and CEO get the org-wide leadership view, separate from Super Admin', () => {
    expect(resolveView({ ...base, roles: ['MD'], permissions: [] })).toBe('owner');
    expect(resolveView({ ...base, roles: ['CEO'], permissions: [] })).toBe('owner');
    expect(VIEW_TITLES.owner.title).toBe('Leadership overview');
    expect('admin').not.toBe(resolveView({ ...base, roles: ['MD'], permissions: [] }));
  });

  it('Super Admin wins even if the account also carries MD or CEO', () => {
    expect(resolveView({ ...base, roles: ['MD', 'CEO', 'Super Admin'], permissions: [] })).toBe('admin');
  });

  it('desk roles keep their own views', () => {
    expect(resolveView({ ...base, roles: ['HR Manager'] })).toBe('hr');
    expect(resolveView({ ...base, roles: ['Finance Manager'] })).toBe('finance');
    expect(resolveView({ ...base, roles: ['Finance'] })).toBe('finance');
    expect(resolveView({ ...base, roles: ['Team Leader'] })).toBe('team');
    expect(resolveView({ ...base, roles: ['Operations Manager'] })).toBe('operations');
    expect(resolveView({ ...base, roles: ['Employee'] })).toBe('staff');
  });

  it('a direct admin.* grant does not promote an employee to the leadership dashboard', () => {
    expect(resolveView({ ...base, roles: ['Employee'], permissions: ['crm.*', 'admin.*'] })).toBe('staff');
  });

  it('leadership views are Super Admin and MD/CEO only', () => {
    expect(isLeadershipView('admin')).toBe(true);
    expect(isLeadershipView('owner')).toBe(true);
    expect(isLeadershipView('operations')).toBe(false);
    expect(isLeadershipView('staff')).toBe(false);
  });

  it('MD, CEO and Super Admin can assign tasks to anyone; a plain employee cannot', () => {
    expect(canAssignTasksToAnyone({ ...base, roles: ['MD'] })).toBe(true);
    expect(canAssignTasksToAnyone({ ...base, roles: ['CEO'] })).toBe(true);
    expect(canAssignTasksToAnyone({ ...base, roles: ['Super Admin'] })).toBe(true);
    expect(canAssignTasksToAnyone({ ...base, roles: ['Employee'], permissions: ['crm.*'] })).toBe(false);
  });
});

describe('per-user permission guard rails', () => {
  const superAdmin = { ...base, roles: ['Super Admin'], permissions: ['*'] };
  const md = { ...base, roles: ['MD'], permissions: ['admin.*'] };
  const ceo = { ...base, roles: ['CEO'], permissions: ['admin.*'] };
  const employee = { ...base, roles: ['Employee'], permissions: ['crm.*'] };
  const directAdmin = { ...base, roles: ['Employee'], permissions: ['crm.*', 'admin.*'] };

  it('only Super Admin is recognized as the owner account', () => {
    expect(isSuperAdmin(superAdmin)).toBe(true);
    expect(isSuperAdmin(md)).toBe(false);
    expect(isAdminRoleLike(directAdmin)).toBe(false);
  });

  it('Super Admin can manage every account; MD/CEO can manage everyone except a Super Admin', () => {
    expect(canManageUser(superAdmin, { roles: ['Super Admin'] })).toBe(true);
    expect(canManageUser(superAdmin, { roles: ['MD'] })).toBe(true);
    expect(canManageUser(md, { roles: ['Employee'] })).toBe(true);
    expect(canManageUser(md, { roles: ['Super Admin'] })).toBe(false);
    expect(canManageUser(ceo, { roles: ['Super Admin'] })).toBe(false);
    expect(canManageUser(employee, { roles: ['Employee'] })).toBe(false);
  });

  it('a direct admin.* grantee can administer users but still cannot touch a Super Admin', () => {
    expect(canManageUser(directAdmin, { roles: ['Employee'] })).toBe(true);
    expect(canManageUser(directAdmin, { roles: ['Super Admin'] })).toBe(false);
  });

  it('only Super Admin may grant or revoke admin.* and *', () => {
    expect(canGrantPermission(superAdmin, 'admin.*')).toBe(true);
    expect(canGrantPermission(superAdmin, '*')).toBe(true);
    expect(canGrantPermission(md, 'admin.*')).toBe(false);
    expect(canGrantPermission(md, '*')).toBe(false);
    expect(canGrantPermission(ceo, 'admin.*')).toBe(false);
    expect(canGrantPermission(md, 'reports.*')).toBe(true);
    expect(canGrantPermission(employee, 'reports.*')).toBe(false);
  });

  it('only Super Admin may assign or remove the Super Admin role', () => {
    expect(canAssignRole(superAdmin, 'Super Admin')).toBe(true);
    expect(canAssignRole(md, 'Super Admin')).toBe(false);
    expect(canAssignRole(md, 'Finance Manager')).toBe(true);
    expect(canAssignRole(employee, 'Employee')).toBe(false);
  });

  it('direct grants add to role permissions without removing them', () => {
    const u = { ...base, roles: ['Employee'], permissions: ['crm.*', 'reports.*'], directPermissions: ['reports.*'] };
    expect(hasPermission(u, 'reports.*')).toBe(true);
    expect(hasPermission(u, 'crm.*')).toBe(true);
    expect(hasPermission(u, 'finance.*')).toBe(false);
  });
});

function isAdminRoleLike(u: SessionUser) {
  return u.roles.some((r) => ['Super Admin', 'MD', 'CEO'].includes(r));
}
