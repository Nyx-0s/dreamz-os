import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const schema = z.object({
  userIds: z.array(z.string().min(1)).max(500),
});

/**
 * PUT /api/lead-sheets/[id]/access  (Super Admin only)
 * Replaces the list of individual people who can see this sheet and its leads.
 * Access is per person — never by role — so the body is exactly the set of user ids
 * that should keep access; anyone left out is revoked.
 */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const actor = await requireUser();
    if (!isSuperAdmin(actor)) return bad('Only the Super Admin can manage sheet access', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());

    const sheet = await prisma.leadSheet.findUnique({ where: { id }, select: { id: true, name: true, deletedAt: true } });
    if (!sheet || sheet.deletedAt) return bad('Sheet not found', 404);

    // Only active accounts can be granted; Super Admin already sees every sheet.
    const wanted = Array.from(new Set(parsed.data.userIds));
    const eligible = await prisma.user.findMany({
      where: { id: { in: wanted }, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, roles: { select: { role: { select: { name: true } } } } },
    });
    const targetIds = eligible.filter((u) => !u.roles.some((r) => r.role.name === 'Super Admin')).map((u) => u.id);
    const ignored = wanted.filter((uid) => !targetIds.includes(uid));

    const before = await prisma.leadSheetAccess.findMany({ where: { sheetId: id }, select: { userId: true } });
    const beforeIds = before.map((b) => b.userId);
    const toAdd = targetIds.filter((uid) => !beforeIds.includes(uid));
    const toRemove = beforeIds.filter((uid) => !targetIds.includes(uid));

    await prisma.$transaction([
      ...(toRemove.length ? [prisma.leadSheetAccess.deleteMany({ where: { sheetId: id, userId: { in: toRemove } } })] : []),
      ...(toAdd.length
        ? [prisma.leadSheetAccess.createMany({ data: toAdd.map((userId) => ({ sheetId: id, userId, grantedById: actor.id })), skipDuplicates: true })]
        : []),
    ]);

    await auditLog({
      actorId: actor.id, action: 'UPDATE', entityType: 'LeadSheetAccess', entityId: id,
      summary: `Sheet "${sheet.name}" access: +${toAdd.length} / -${toRemove.length} people`,
      before: { userIds: beforeIds }, after: { userIds: targetIds },
    });

    const access = await prisma.leadSheetAccess.findMany({
      where: { sheetId: id },
      select: { userId: true, user: { select: { id: true, name: true, email: true } } },
    });
    return ok({ grantedUserIds: access.map((a) => a.userId), access: access.map((a) => a.user), ignored });
  } catch (e) { return handleApiError(e); }
}
