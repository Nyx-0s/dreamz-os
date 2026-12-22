import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { buildMetaAdminStatusSummary } from '@/lib/meta/analytics';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*') && !hasPermission(user, 'admin.*')) {
      return bad('Forbidden', 403);
    }
    const summary = await buildMetaAdminStatusSummary();
    return ok(summary);
  } catch (e) {
    return handleApiError(e);
  }
}
