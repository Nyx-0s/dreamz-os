import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requireUser } from '@/lib/rbac';

// Minimal user picker for internal assignment/messaging UIs (no email/roles exposed).
export async function GET() {
  try {
    await requireUser();
    const users = await prisma.user.findMany({
      where: { deletedAt: null, status: 'ACTIVE' },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 200,
    });
    return ok({ users });
  } catch (e) { return handleApiError(e); }
}
