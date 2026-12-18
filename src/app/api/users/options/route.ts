import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requireUser, canAssignWork } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Minimal user picker for internal assignment/messaging UIs (no email/roles exposed).
export async function GET() {
  try {
    const me = await requireUser();
    const users = await prisma.user.findMany({
      where: { deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return ok({ users, canAssign: canAssignWork(me) });
  } catch (e) { return handleApiError(e); }
}
