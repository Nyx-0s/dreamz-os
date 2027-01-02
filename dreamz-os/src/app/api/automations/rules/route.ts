import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { listAutomationRules, upsertAutomationRuleSetting } from '@/lib/automation';
import { auditLog } from '@/lib/audit';

export async function GET() {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    return ok({ rules: await listAutomationRules() });
  } catch (e) { return handleApiError(e); }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    const body = await req.json();
    const ruleId = String(body?.ruleId || '');
    if (!ruleId) return bad('ruleId is required');
    const updated = await upsertAutomationRuleSetting(ruleId, { enabled: body?.enabled, requireApproval: body?.requireApproval, config: body?.config }, user.id);
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'AutomationRuleSetting', entityId: ruleId, summary: 'Updated automation rule ' + ruleId, after: { enabled: updated.enabled, requireApproval: updated.requireApproval, config: updated.config } });
    return ok({ rule: updated });
  } catch (e) { return handleApiError(e); }
}
