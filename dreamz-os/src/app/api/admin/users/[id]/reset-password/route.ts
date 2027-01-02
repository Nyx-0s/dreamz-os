import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireAdminRole, canManageUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { generateTemporaryPassword } from '@/lib/password';

/** Admin: issue a fresh temporary password (returned once) and force rotation on next sign-in. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const actor = await requireAdminRole();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `admin-reset-pw:${actor.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const target = await prisma.user.findUnique({
      where: { id: id },
      select: { id: true, email: true, deletedAt: true, roles: { include: { role: { select: { name: true } } } } },
    });
    if (!target || target.deletedAt) return bad('User not found', 404);
    if (!canManageUser(actor, { roles: (target.roles || []).map((r) => r.role.name) })) return bad('Only a Super Admin can reset the password of a Super Admin account', 403);
    if (target.id === actor.id) return bad('Use your own password change page to change your password', 400);

    const temporaryPassword = generateTemporaryPassword(16);
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    await prisma.user.update({ where: { id: target.id }, data: { passwordHash, mustChangePassword: true } });
    await auditLog({ actorId: actor.id, action: 'RESET_USER_PASSWORD', entityType: 'User', entityId: target.id, summary: `Temporary password issued for ${target.email}` });
    return ok({ temporaryPassword, mustChangePassword: true });
  } catch (e) { return handleApiError(e); }
}
