import { describe, it, expect } from 'vitest';
import { generateTemporaryPassword, passwordPolicyError, PASSWORD_MIN_LENGTH } from './password';
import { APPROVED_ROLES, DEPARTMENTS, ROLE_PERMISSIONS, isApprovedRole, isApprovedDepartment, ALL_PERMISSION_KEYS, FINANCE_APPROVER_ROLES, HR_ADMIN_ROLES } from './org';

describe('password policy', () => {
  it('requires at least 12 characters', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(12);
    expect(passwordPolicyError('Ab1!short')).toMatch(/at least 12/i);
  });

  it('requires upper, lower, digit and symbol', () => {
    expect(passwordPolicyError('alllowercase123!')).toMatch(/upper and lower/i);
    expect(passwordPolicyError('ALLUPPERCASE123!')).toMatch(/upper and lower/i);
    expect(passwordPolicyError('NoDigitsHere!!')).toMatch(/number/i);
    expect(passwordPolicyError('NoSymbolsHere123')).toMatch(/symbol/i);
  });

  it('accepts a compliant password', () => {
    expect(passwordPolicyError('DreamzPass@2026')).toBeNull();
  });

  it('rejects non-strings and over-long input', () => {
    expect(passwordPolicyError(undefined as any)).toMatch(/at least 12/i);
    expect(passwordPolicyError('Aa1!' + 'x'.repeat(210))).toMatch(/too long/i);
  });

  it('generated temporary passwords always satisfy the policy and are unique', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const pw = generateTemporaryPassword();
      expect(pw.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
      expect(passwordPolicyError(pw)).toBeNull();
      seen.add(pw);
    }
    expect(seen.size).toBe(100);
  });

  it('clamps generated length to the policy bounds', () => {
    expect(generateTemporaryPassword(4).length).toBe(PASSWORD_MIN_LENGTH);
    expect(generateTemporaryPassword(500).length).toBe(64);
  });
});

describe('owner-approved organisation definitions', () => {
  it('contains the ten approved roles and twelve departments', () => {
    expect([...APPROVED_ROLES]).toEqual(['Super Admin', 'MD', 'CEO', 'HR Manager', 'Operations Manager', 'Team Leader', 'Employee', 'Finance Manager', 'Trainer', 'Reception']);
    expect(DEPARTMENTS).toHaveLength(12);
    expect(DEPARTMENTS).toContain('HR & Administration');
    expect(DEPARTMENTS).toContain('IT & Automation');
  });

  it('does not include the retired Department Head / Finance Executive roles', () => {
    expect(isApprovedRole('Department Head')).toBe(false);
    expect(isApprovedRole('Finance Executive')).toBe(false);
    expect(isApprovedDepartment('Random Dept')).toBe(false);
    expect(isApprovedDepartment('Finance')).toBe(true);
  });

  it('finance approvers are exactly Super Admin, MD and CEO', () => {
    expect([...FINANCE_APPROVER_ROLES].sort()).toEqual(['CEO', 'MD', 'Super Admin']);
    expect(FINANCE_APPROVER_ROLES).not.toContain('Finance Manager');
    expect(FINANCE_APPROVER_ROLES).not.toContain('HR Manager');
    expect(FINANCE_APPROVER_ROLES).not.toContain('Operations Manager');
  });

  it('Finance Manager bundle has no hrms/admin/settings grant; HR admins include HR Manager', () => {
    expect(ROLE_PERMISSIONS['Finance Manager']).toEqual(['finance.*', 'reports.*']);
    expect(ROLE_PERMISSIONS['Finance Manager']).not.toContain('admin.*');
    expect(ROLE_PERMISSIONS['Finance Manager']).not.toContain('hrms.*');
    expect(HR_ADMIN_ROLES).toEqual(['Super Admin', 'MD', 'CEO', 'HR Manager']);
    expect(ROLE_PERMISSIONS['HR Manager']).not.toContain('finance.*');
  });

  it('every role bundle only uses known permission keys', () => {
    const known = new Set<string>(ALL_PERMISSION_KEYS);
    for (const role of APPROVED_ROLES) {
      for (const perm of ROLE_PERMISSIONS[role]) expect(known.has(perm)).toBe(true);
    }
  });
});
