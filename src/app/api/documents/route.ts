import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';

export async function GET() {
  try {
    const user = await requirePermission('documents.*');
    const where: any = { deletedAt: null };
    if (!isManagerRole(user)) {
      where.OR = [
        { uploadedById: user.id },
        { links: { some: { case: { ownerId: user.id } } } },
        { links: { some: { case: { ownerId: null } } } },
      ];
    }
    const documents = await prisma.document.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, include: { links: true, _count: { select: { accessLogs: true } } } });
    return ok({ documents });
  } catch (e) { return handleApiError(e); }
}
