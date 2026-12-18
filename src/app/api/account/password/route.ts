import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { getSessionUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { passwordPolicyError } from '@/lib/password';

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(1),
});

/** Self-service password change. Also clears the forced "must change password" flag from admin onboarding. */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) return bad('Unauthorized', 401);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `password-change:${user.id}`), limit: 10, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { currentPassword, newPassword } = parsed.data;

    const policyError = passwordPolicyError(newPassword);
    if (policyError) return bad(policyError, 400);
    if (newPassword === currentPassword) return bad('New password must be different from the current password', 400);

    const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, passwordHash: true, status: true, deletedAt: true } });
    if (!dbUser || dbUser.status !== 'ACTIVE' || dbUser.deletedAt) return bad('Unauthorized', 401);
    const matches = await bcrypt.compare(currentPassword, dbUser.passwordHash);
    if (!matches) return bad('Current password is incorrect', 400);

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false, passwordChangedAt: new Date() },
    });
    await auditLog({ actorId: user.id, action: 'CHANGE_PASSWORD', entityType: 'User', entityId: user.id, summary: 'User changed their own password' });
    return ok({ ok: true, message: 'Password updated. Please sign in again.' });
  } catch (e) {
    return handleApiError(e);
  }
}
