import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { purgeNonExecutives } from '@/lib/employee-cleanup';

/**
 * Super Admin only: archive every staff account except Super Admin, MD and CEO.
 * Body: { confirm: "REMOVE" }. Nothing is hard-deleted — history stays, sign-in is blocked.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('admin.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `purge-staff:${user.id}`), limit: 5, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const body = await req.json().catch(() => ({}));
    if (body?.confirm !== 'REMOVE') return bad('Type REMOVE to confirm', 400);
    const summary = await purgeNonExecutives(user.id);
    return ok({ summary });
  } catch (e) { return handleApiError(e); }
}
