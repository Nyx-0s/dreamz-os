/**
 * Owner-approved organisation definitions (Dreamz Power, Rohtak).
 * Used by role sync, onboarding, and admin UI. Additive: legacy roles stay in the DB.
 */

export const DEPARTMENTS = [
  'Management',
  'HR & Administration',
  'Sales & Counselling',
  'Immigration',
  'Language Academy',
  'MBBS Abroad',
  'Education',
  'Finance',
  'Marketing',
  'IT & Automation',
  'Foundation',
  'Infra Solutions',
] as const;

export type Department = (typeof DEPARTMENTS)[number];

export const APPROVED_ROLES = [
  'Super Admin',
  'MD',
  'CEO',
  'HR Manager',
  'Operations Manager',
  'Team Leader',
  'Employee',
  'Finance Manager',
  'Trainer',
  'Reception',
] as const;

export type ApprovedRole = (typeof APPROVED_ROLES)[number];

/** Roles that may approve any financial movement (owner policy: MD or CEO; Super Admin retains break-glass access). */
export const FINANCE_APPROVER_ROLES: string[] = ['Super Admin', 'MD', 'CEO'];

/** Roles that can administer users/roles/permissions. Owner policy: Super Admin only (god mode). */
export const ADMIN_ROLES: string[] = ['Super Admin'];

/**
 * The owner account: above MD and CEO. Sees every dashboard/view, can administer every account,
 * and is the only one who may hand out admin-level permissions (`*`, `admin.*`) or the Super Admin role.
 */
export const SUPER_ADMIN_ROLE = 'Super Admin';

/** Permissions only a Super Admin may grant or revoke per user. */
export const SUPER_ADMIN_ONLY_PERMISSIONS: string[] = ['*', 'admin.*'];

/** Roles that only a Super Admin may assign to (or remove from) an account. */
export const SUPER_ADMIN_ONLY_ROLES: string[] = [SUPER_ADMIN_ROLE];

/** Roles with org-wide HR administration. */
export const HR_ADMIN_ROLES: string[] = ['Super Admin', 'MD', 'CEO', 'HR Manager'];

/** Permission bundles for approved roles. Missing bundles never remove legacy permissions. */
export const ROLE_PERMISSIONS: Record<ApprovedRole, string[]> = {
  'Super Admin': ['*'],
  // MD / CEO run the business but do NOT have user-administration (god mode); only Super Admin has it.
  MD: ['reports.*', 'crm.*', 'pipelines.*', 'immigration.*', 'academy.*', 'mbbs.*', 'education.*', 'infra.*', 'foundation.*', 'finance.*', 'hrms.*', 'documents.*', 'calls.*', 'settings.*', 'legal.*', 'inventory.*'],
  CEO: ['reports.*', 'crm.*', 'pipelines.*', 'immigration.*', 'academy.*', 'mbbs.*', 'education.*', 'infra.*', 'foundation.*', 'finance.*', 'hrms.*', 'documents.*', 'calls.*', 'settings.*', 'legal.*', 'inventory.*'],
  'HR Manager': ['hrms.*', 'documents.*', 'reports.*', 'calls.*'],
  'Operations Manager': ['crm.*', 'pipelines.*', 'immigration.*', 'academy.*', 'mbbs.*', 'education.*', 'infra.*', 'foundation.*', 'documents.*', 'reports.*', 'calls.*', 'inventory.*'],
  // hrms.* is scoped to the leader's own team/department by scopedEmployeeIds()/canManageEmployee(); payroll approval is separately gated to MD/CEO.
  'Team Leader': ['crm.*', 'pipelines.*', 'immigration.*', 'academy.*', 'documents.*', 'reports.*', 'calls.read', 'hrms.*', 'legal.*'],
  // Standard employee: create leads, own tasks, self attendance only.
  Employee: ['crm.*'],
  'Finance Manager': ['finance.*', 'reports.*'],
  // Trainer: CRM, DUP (dedupe), messages, notifications, reports, Academy (student entry/attendance/assessments), Documents, Legal, Settings.
  Trainer: ['crm.*', 'academy.*', 'documents.*', 'legal.*', 'reports.*'],
  // Reception: everything trainers have, plus immigration lead intake (language level, fee received).
  Reception: ['crm.*', 'academy.*', 'documents.*', 'legal.*', 'reports.*', 'immigration.*'],
};

export const ALL_PERMISSION_KEYS = [
  '*', 'crm.*', 'pipelines.*', 'immigration.*', 'academy.*', 'mbbs.*', 'education.*', 'infra.*', 'foundation.*',
  'hrms.*', 'finance.*', 'documents.*', 'reports.*', 'settings.*', 'admin.*', 'calls.*', 'calls.read', 'calls.manage', 'legal.*', 'inventory.*',
] as const;

export function isApprovedRole(role: string): role is ApprovedRole {
  return (APPROVED_ROLES as readonly string[]).includes(role);
}

export function isApprovedDepartment(dept: string): dept is Department {
  return (DEPARTMENTS as readonly string[]).includes(dept);
}
