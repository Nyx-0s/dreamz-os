import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { assertSameOrigin } from '@/lib/csrf';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { retryMetaReceipt } from '@/lib/meta/processor';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*') && !hasPermission(user, 'admin.*')) {
      return bad('Forbidden', 403);
    }

    const { id } = await context.params;
    const result = await retryMetaReceipt(id, user.id);
    return ok(result);
  } catch (e) {
    if (e instanceof Error && e.message === 'NOT_FOUND') {
      return bad('Receipt not found', 404);
    }
    return handleApiError(e);
  }
}
