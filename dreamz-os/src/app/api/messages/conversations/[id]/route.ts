import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin } from '@/lib/rbac';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const userLite = { select: { id: true, name: true, email: true } } as const;
const sendSchema = z.object({ body: z.string().trim().min(1).max(4000) });
const addSchema = z.object({ addMemberIds: z.array(z.string().min(1)).min(1).max(50) });

/**
 * One conversation.
 *  - GET  → members read the thread (their read marker moves forward).
 *           The Super Admin (owner) can also read any conversation read-only without being a member;
 *           that view is silent: no membership, no read marker, no audit entry, nothing visible to participants.
 *  - POST → send a message. Members only (the owner's overview is read-only).
 *  - PATCH→ a member adds colleagues to a group.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const me = await requireUser();
    const conv = await prisma.conversation.findUnique({
      where: { id: id },
      include: {
        members: { include: { user: userLite } },
        messages: { orderBy: { createdAt: 'asc' }, take: 400, include: { sender: userLite } },
      },
    });
    if (!conv) return bad('Conversation not found', 404);
    const membership = conv.members.find((m) => m.userId === me.id);
    const ownerReadOnly = !membership && isSuperAdmin(me);
    if (!membership && !ownerReadOnly) return bad('Conversation not found', 404);

    if (membership) {
      await prisma.conversationMember.update({
        where: { conversationId_userId: { conversationId: conv.id, userId: me.id } },
        data: { lastReadAt: new Date() },
      }).catch(() => {});
    }
    return ok({
      conversation: { id: conv.id, type: conv.type, name: conv.name, members: conv.members.map((m) => m.user) },
      messages: conv.messages,
      readOnly: !membership,
    });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const me = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `chat-send:${me.id}`), limit: 90, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many messages in a short time — please slow down', 429);
    const parsed = sendSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return bad('Write a message (1–4000 characters)', 400, parsed.error.flatten());

    const conv = await prisma.conversation.findUnique({ where: { id: id }, include: { members: { select: { userId: true } } } });
    if (!conv) return bad('Conversation not found', 404);
    if (!conv.members.some((m) => m.userId === me.id)) return bad('You are not a member of this conversation', 403);

    const now = new Date();
    const message = await prisma.chatMessage.create({
      data: { conversationId: conv.id, senderId: me.id, body: parsed.data.body },
      include: { sender: userLite },
    });
    await prisma.conversation.update({ where: { id: conv.id }, data: { updatedAt: now } });
    await prisma.conversationMember.update({ where: { conversationId_userId: { conversationId: conv.id, userId: me.id } }, data: { lastReadAt: now } }).catch(() => {});

    // In-app notification for every other member: powers the bell badge and the always-on desktop notification.
    const others = conv.members.map((m) => m.userId).filter((id) => id !== me.id);
    if (others.length > 0) {
      const title = conv.type === 'GROUP' ? `${me.name || 'Someone'} · ${conv.name || 'Group'}` : (me.name || 'New message');
      const preview = parsed.data.body.length > 160 ? `${parsed.data.body.slice(0, 157)}…` : parsed.data.body;
      await prisma.notification.createMany({
        data: others.map((userId) => ({ userId, channel: 'IN_APP', title, body: preview, status: 'PENDING', meta: { kind: 'chat', conversationId: conv.id, messageId: message.id } })),
      });
    }
    return ok({ message }, 201);
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const me = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const parsed = addSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return bad('Pick at least one colleague to add', 400, parsed.error.flatten());
    const conv = await prisma.conversation.findUnique({ where: { id: id }, include: { members: { select: { userId: true } } } });
    if (!conv) return bad('Conversation not found', 404);
    if (!conv.members.some((m) => m.userId === me.id)) return bad('Only members can add people to this chat', 403);
    if (conv.type !== 'GROUP') return bad('People can only be added to group chats', 400);
    const existingIds = new Set(conv.members.map((m) => m.userId));
    const active = await prisma.user.findMany({ where: { id: { in: parsed.data.addMemberIds }, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
    const toAdd = active.map((u) => u.id).filter((id) => !existingIds.has(id));
    if (toAdd.length > 0) {
      await prisma.conversationMember.createMany({ data: toAdd.map((userId) => ({ conversationId: conv.id, userId })), skipDuplicates: true });
    }
    return ok({ added: toAdd.length, memberIds: Array.from(new Set([...existingIds, ...toAdd])) });
  } catch (e) { return handleApiError(e); }
}
