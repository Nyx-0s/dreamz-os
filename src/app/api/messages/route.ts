import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({ recipientId: z.string().min(1), subject: z.string().max(200).optional(), body: z.string().min(1).max(5000) });

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    const box = new URL(req.url).searchParams.get('box') || 'inbox';
    const where = box === 'sent' ? { senderId: user.id } : { recipientId: user.id };
    const messages = await (prisma as any).internalMessage.findMany({
      where,
      include: { sender: { select: { id:true, name:true, email:true } }, recipient: { select: { id:true, name:true, email:true } } },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    return ok({ messages });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `msg-send:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    if (parsed.data.recipientId === user.id) return bad('Cannot message yourself', 400);
    const to = await prisma.user.findFirst({ where: { id: parsed.data.recipientId, deletedAt: null }, select:{id:true} });
    if (!to) return bad('Recipient not found', 404);
    const msg = await (prisma as any).internalMessage.create({ data: { senderId: user.id, recipientId: parsed.data.recipientId, subject: parsed.data.subject || null, body: parsed.data.body } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'InternalMessage', entityId: msg.id, summary: 'Internal message sent', after: { recipientId: msg.recipientId } });
    return ok({ message: msg }, 201);
  } catch (e) { return handleApiError(e); }
}
