import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const userLite = { select: { id: true, name: true, email: true } } as const;

/**
 * Chat conversations.
 *  - GET            → the caller's own 1:1 and group chats (with unread counts).
 *  - GET ?all=1     → Super Admin only: every conversation in the workspace, read-only.
 *                     This owner overview is deliberately NOT written to the shared audit log.
 *  - POST           → start a DIRECT chat with one colleague, or create a GROUP chat.
 */
export async function GET(req: NextRequest) {
  try {
    const me = await requireUser();
    const sp = new URL(req.url).searchParams;
    const wantsAll = sp.get('all') === '1';

    if (wantsAll) {
      if (!isSuperAdmin(me)) return bad('Only the Super Admin can open all conversations', 403);
      const all = await prisma.conversation.findMany({
        orderBy: { updatedAt: 'desc' },
        take: 300,
        include: {
          members: { include: { user: userLite } },
          messages: { orderBy: { createdAt: 'desc' }, take: 1, include: { sender: userLite } },
          _count: { select: { messages: true } },
        },
      });
      return ok({
        scope: 'all',
        conversations: all.map((c) => ({
          id: c.id,
          type: c.type,
          name: c.name,
          updatedAt: c.updatedAt,
          members: c.members.map((m) => m.user),
          lastMessage: c.messages[0] ? { id: c.messages[0].id, body: c.messages[0].body, createdAt: c.messages[0].createdAt, senderId: c.messages[0].senderId, senderName: c.messages[0].sender.name } : null,
          messageCount: c._count.messages,
        })),
      });
    }

    const memberships = await prisma.conversationMember.findMany({ where: { userId: me.id }, select: { conversationId: true, lastReadAt: true } });
    const lastRead = new Map(memberships.map((m) => [m.conversationId, m.lastReadAt]));
    const ids = memberships.map((m) => m.conversationId);
    const convs = ids.length === 0 ? [] : await prisma.conversation.findMany({
      where: { id: { in: ids } },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      include: {
        members: { include: { user: userLite } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1, include: { sender: userLite } },
        _count: { select: { messages: true } },
      },
    });
    const decorated = await Promise.all(convs.map(async (c) => {
      const since = lastRead.get(c.id) || null;
      const unread = await prisma.chatMessage.count({ where: { conversationId: c.id, senderId: { not: me.id }, ...(since ? { createdAt: { gt: since } } : {}) } });
      const last = c.messages[0];
      return {
        id: c.id,
        type: c.type,
        name: c.name,
        updatedAt: c.updatedAt,
        members: c.members.map((m) => m.user),
        lastMessage: last ? { id: last.id, body: last.body, createdAt: last.createdAt, senderId: last.senderId, senderName: last.sender.name } : null,
        messageCount: c._count.messages,
        unread,
      };
    }));
    return ok({ scope: 'mine', conversations: decorated, canViewAll: isSuperAdmin(me) });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const me = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `chat-new:${me.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests — please slow down', 429);
    const body = await req.json().catch(() => ({}));
    const type = String(body?.type || '').toUpperCase();

    if (type === 'DIRECT') {
      const targetId = typeof body?.userId === 'string' ? body.userId : '';
      if (!targetId) return bad('Pick a colleague to message', 400);
      if (targetId === me.id) return bad('You cannot start a chat with yourself', 400);
      const target = await prisma.user.findFirst({ where: { id: targetId, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
      if (!target) return bad('That colleague is not an active account', 404);
      const directKey = [me.id, targetId].sort().join(':');
      const existing = await prisma.conversation.findUnique({ where: { directKey }, select: { id: true } });
      if (existing) return ok({ conversation: { id: existing.id }, existed: true });
      const created = await prisma.conversation.create({
        data: { type: 'DIRECT', directKey, createdById: me.id, members: { create: [{ userId: me.id }, { userId: targetId }] } },
        select: { id: true },
      });
      return ok({ conversation: { id: created.id } }, 201);
    }

    if (type === 'GROUP') {
      const name = String(body?.name || '').trim().slice(0, 80);
      if (name.length < 2) return bad('Give the group a name (2–80 characters)', 400);
      const rawIds: unknown = body?.memberIds;
      if (!Array.isArray(rawIds)) return bad('Pick at least one other person for the group', 400);
      const wanted = Array.from(new Set(rawIds.filter((x): x is string => typeof x === 'string' && x.length > 0)));
      if (wanted.length > 200) return bad('A group can have at most 200 members', 400);
      const active = await prisma.user.findMany({ where: { id: { in: wanted }, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
      const memberIds = Array.from(new Set([me.id, ...active.map((u) => u.id)]));
      if (memberIds.length < 2) return bad('Pick at least one other active employee for the group', 400);
      const created = await prisma.conversation.create({
        data: { type: 'GROUP', name, createdById: me.id, members: { create: memberIds.map((userId) => ({ userId })) } },
        select: { id: true },
      });
      await auditLog({ actorId: me.id, action: 'CREATE', entityType: 'Conversation', entityId: created.id, summary: `Created group chat "${name}"`, after: { type: 'GROUP', name, memberCount: memberIds.length } });
      return ok({ conversation: { id: created.id }, memberCount: memberIds.length }, 201);
    }

    return bad('type must be DIRECT or GROUP', 400);
  } catch (e) { return handleApiError(e); }
}
