import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { runAutomations } from '@/lib/automation';

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    const body = await req.json().catch(() => ({}));
    const dryRun = !!body?.dryRun;
    const ruleIds = Array.isArray(body?.ruleIds) ? body.ruleIds : undefined;
    const result = await runAutomations({ dryRun, ruleIds });
    return ok(result);
  } catch (e) { return handleApiError(e); }
}
