import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { AppShell } from '@/components/app-shell';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect('/login');
  const sessionUser = session.user as any;

  // Authoritative DB check: catches accounts deactivated after sign-in and admin-forced password rotation
  // even when the JWT was issued before the flag changed.
  const dbUser = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { status: true, mustChangePassword: true, deletedAt: true } }).catch(() => null);
  if (!dbUser || dbUser.status !== 'ACTIVE' || dbUser.deletedAt) redirect('/login');
  if (dbUser.mustChangePassword) redirect('/change-password');

  return <AppShell user={{ name: session.user.name, email: session.user.email, roles: sessionUser.roles || [], permissions: sessionUser.permissions || [] }}>{children}</AppShell>;
}
