import { isManagerRole, isSuperAdmin, isTeamLeader, type SessionUser } from './rbac';

/**
 * Dashboard views (one per responsibility).
 * - `admin`  : Super Admin (the owner) — every view and every record, above MD/CEO, plus user/permission control.
 * - `owner`  : MD and CEO — org-wide leadership view; can assign tasks to everyone and to any lead or case.
 * - others   : desk views for the remaining roles.
 */
export type DashboardView = 'admin' | 'owner' | 'operations' | 'finance' | 'hr' | 'team' | 'staff';

export const VIEW_TITLES: Record<DashboardView, { title: string; sub: string }> = {
  admin: {
    title: 'Super Admin command centre',
    sub: 'Every view and every record — the MD/CEO leadership dashboard plus full control of users, roles and permissions.',
  },
  owner: { title: 'Leadership overview', sub: 'Company-wide snapshot across sales, delivery, people and money.' },
  operations: { title: 'Operations overview', sub: 'Pipeline, cases and team delivery across every vertical.' },
  finance: { title: 'Finance desk', sub: 'Collections, outstanding balances and items awaiting MD/CEO approval.' },
  hr: { title: 'People & HR desk', sub: 'Headcount, attendance, leave approvals and payroll status.' },
  team: { title: 'Team desk', sub: 'Your team’s pipeline, follow-ups and approvals.' },
  staff: { title: 'My day', sub: 'Your leads, follow-ups, tasks and self-service records.' },
};

/** Super Admin is checked first, so the owner always gets the top view and is never limited by MD/CEO logic. */
export function resolveView(user: SessionUser): DashboardView {
  const roles = user.roles || [];
  if (isSuperAdmin(user)) return 'admin';
  // MD and CEO: leadership dashboard, by role only (a stray admin.* grant never promotes anyone).
  if (roles.includes('MD') || roles.includes('CEO')) return 'owner';
  if (roles.includes('Finance Manager') || roles.includes('Finance')) return 'finance';
  if (roles.includes('HR Manager')) return 'hr';
  if (isTeamLeader(user)) return 'team';
  if (roles.includes('Operations Manager') || roles.includes('Department Head')) return 'operations';
  return 'staff';
}

/** Whole-organisation views: the Super Admin command centre and the MD/CEO leadership overview. */
export function isLeadershipView(view: DashboardView): boolean {
  return view === 'admin' || view === 'owner';
}

/** Who may assign a task to anybody (and attach it to any lead/case): leadership and org-wide managers. */
export function canAssignTasksToAnyone(user: SessionUser): boolean {
  return isLeadershipView(resolveView(user)) || isManagerRole(user);
}
