import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser } from '@/lib/rbac';

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const sp = new URL(req.url).searchParams;
    const unreadOnly = sp.get('unread') === '1';
    const where: any = { userId: user.id };
    if (unreadOnly) where.status = { in: ['PENDING', 'SENT'] };
    const [notifications, unreadCount] = await Promise.all([
      (prisma as any).notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
      (prisma as any).notification.count({ where: { userId: user.id, status: { in: ['PENDING', 'SENT'] } } }),
    ]);
    return ok({ notifications, unreadCount });
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json().catch(() => ({}));
    if (body.markAllRead) {
      await (prisma as any).notification.updateMany({ where: { userId: user.id, status: { in: ['PENDING', 'SENT'] } }, data: { status: 'READ' } });
      return ok({ ok: true });
    }
    const ids = Array.isArray(body.ids) ? body.ids.filter((x: any) => typeof x === 'string') : [];
    if (ids.length) {
      await (prisma as any).notification.updateMany({ where: { userId: user.id, id: { in: ids } }, data: { status: 'READ' } });
      return ok({ ok: true });
    }
    return bad('Invalid request', 400);
  } catch (e) { return handleApiError(e); }
}
