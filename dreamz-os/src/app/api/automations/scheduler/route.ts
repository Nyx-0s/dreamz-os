import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { getSessionUser, hasPermission, isManagerRole } from '@/lib/rbac';
import { runAutomations } from '@/lib/automation';
import { auditLog } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    const secret = process.env.AUTOMATION_CRON_SECRET;
    const header = req.headers.get('x-automation-secret') || '';
    let actorId: string | null = null;
    let authorized = false;

    if (secret && header && header === secret) {
      authorized = true;
      actorId = 'scheduler';
    } else {
      const user = await getSessionUser();
      if (user && (isManagerRole(user) || hasPermission(user, 'settings.*'))) {
        authorized = true;
        actorId = user.id;
      }
    }

    if (!authorized) return bad('Unauthorized', 401);

    const body = await req.json().catch(() => ({}));
    const dryRun = !!body?.dryRun;
    // Scheduler never auto-approves rules that require approval.
    const result = await runAutomations({ dryRun, ruleIds: Array.isArray(body?.ruleIds) ? body.ruleIds : undefined, actorId: actorId || undefined, approved: false });
    await auditLog({ actorId: actorId === 'scheduler' ? null : actorId, action: 'RUN', entityType: 'AutomationScheduler', entityId: 'scheduler', summary: `Scheduler automation run (dryRun=${dryRun})`, after: { dryRun, ranAt: (result as any)?.ranAt } });
    return ok(result);
  } catch (e) { return handleApiError(e); }
}
