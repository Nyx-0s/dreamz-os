import { ok, handleApiError, bad } from '@/lib/api';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { AUTOMATION_RULES } from '@/lib/automation';

export async function GET() {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    return ok({ rules: AUTOMATION_RULES });
  } catch (e) { return handleApiError(e); }
}
