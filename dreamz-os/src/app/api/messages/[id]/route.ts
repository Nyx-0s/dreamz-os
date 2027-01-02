import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser } from '@/lib/rbac';

export async function PATCH(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requireUser();
    const msg = await (prisma as any).internalMessage.findUnique({ where: { id: id } });
    if (!msg) return bad('Not found', 404);
    if (msg.recipientId !== user.id) return bad('Forbidden', 403);
    const updated = await (prisma as any).internalMessage.update({ where: { id: id }, data: { readAt: new Date() } });
    return ok({ message: updated });
  } catch (e) { return handleApiError(e); }
}
