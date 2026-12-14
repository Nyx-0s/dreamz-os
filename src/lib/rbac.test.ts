import { describe, it, expect } from 'vitest';
import { hasPermission, canAccessOwnedRecord, isManagerRole, ownedWhere } from './rbac';

const base = { id: 'u1', email: 'a@b.com', name: 'A', roles: [] as string[], permissions: [] as string[] };
const staff = { ...base, roles: ['Counsellor'], permissions: ['crm.*'] };
const manager = { ...base, roles: ['Department Head'], permissions: ['crm.*'] };

describe('hasPermission', () => {
  it('allows Super Admin', () => {
    expect(hasPermission({ ...base, roles: ['Super Admin'] }, 'crm.leads.read')).toBe(true);
  });
  it('allows exact permission', () => {
    expect(hasPermission({ ...base, permissions: ['crm.leads.read'] }, 'crm.leads.read')).toBe(true);
  });
  it('allows wildcard scope', () => {
    expect(hasPermission({ ...base, permissions: ['crm.*'] }, 'crm.leads.read')).toBe(true);
  });
  it('denies missing permission', () => {
    expect(hasPermission({ ...base, permissions: ['academy.*'] }, 'crm.leads.read')).toBe(false);
  });
});

describe('record ownership scope', () => {
  it('manager can access any record', () => {
    expect(canAccessOwnedRecord({ ...base, roles: ['MD'] }, 'other-user')).toBe(true);
  });
  it('owner can access own record', () => {
    expect(canAccessOwnedRecord({ ...base, roles: ['Counsellor'] }, 'u1')).toBe(true);
  });
  it('non-owner counsellor cannot access another owner record', () => {
    expect(canAccessOwnedRecord({ ...base, roles: ['Counsellor'] }, 'other-user')).toBe(false);
  });
  it('unassigned record is accessible to permitted staff', () => {
    expect(canAccessOwnedRecord({ ...base, roles: ['Counsellor'] }, null)).toBe(true);
  });
  it('recognizes manager roles', () => {
    expect(isManagerRole({ ...base, roles: ['Department Head'] })).toBe(true);
    expect(isManagerRole({ ...base, roles: ['Counsellor'] })).toBe(false);
  });
  it('ownedWhere scopes non-managers to own/unassigned records', () => {
    expect(ownedWhere(staff as any)).toEqual({ OR: [{ ownerId: 'u1' }, { ownerId: null }] });
    expect(ownedWhere(manager as any)).toEqual({});
  });
});
