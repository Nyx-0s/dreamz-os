import { getServerSession } from 'next-auth';
import { authOptions } from './auth';
import { prisma } from './prisma';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  roles: string[];
  permissions: string[];
};

export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await getServerSession(authOptions);
  return (session?.user as SessionUser) ?? null;
}

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw new Error('UNAUTHORIZED');
  return user;
}

export function hasPermission(user: SessionUser, permission: string) {
  if (user.roles.includes('Super Admin')) return true;
  if (user.permissions.includes(permission)) return true;
  // allow wildcard prefix e.g. crm.*
  const [scope] = permission.split('.');
  return user.permissions.includes(`${scope}.*`) || user.permissions.includes('*');
}

export function isManagerRole(user: SessionUser) {
  return user.roles.some(r => ['Super Admin', 'MD', 'Operations Manager', 'Department Head', 'HR Manager', 'Finance'].includes(r));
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

export async function requirePermission(permission: string) {
  const user = await requireUser();
  if (!hasPermission(user, permission)) throw new Error('FORBIDDEN');
  return user;
}

export async function getUserWithAccess(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
  });
  if (!user) return null;
  const roles = user.roles.map((r) => r.role.name);
  const permissions = Array.from(new Set(user.roles.flatMap((r) => r.role.permissions.map((p) => p.permission.key))));
  return { id: user.id, email: user.email, name: user.name, roles, permissions };
}
