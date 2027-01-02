import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { runAutomations } from '@/lib/automation';
import { auditLog } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    const body = await req.json().catch(() => ({}));
    const dryRun = !!body?.dryRun;
    const approved = !!body?.approved;
    const ruleIds = Array.isArray(body?.ruleIds) ? body.ruleIds : undefined;
    const result = await runAutomations({ dryRun, ruleIds, actorId: user.id, approved });
    await auditLog({ actorId: user.id, action: 'RUN', entityType: 'Automation', entityId: 'manual-run', summary: `Manual automation run (dryRun=${dryRun}, approved=${approved})`, after: { dryRun, approved, ruleIds, ranAt: (result as any)?.ranAt } });
    return ok(result);
  } catch (e) { return handleApiError(e); }
}
