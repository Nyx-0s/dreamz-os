import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { assertSameOrigin } from '@/lib/csrf';
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { verifyMetaAccessAndSubscription, subscribePageToLeadgen, MetaGraphError } from '@/lib/meta/graph-client';
import { auditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*') && !hasPermission(user, 'admin.*')) {
      return bad('Forbidden', 403);
    }

    const body = await req.json().catch(() => ({}));
    const action = body?.action === 'subscribe' ? 'subscribe' : 'verify';

    if (action === 'subscribe') {
      try {
        const sub = await subscribePageToLeadgen();
        await auditLog({
          actorId: user.id,
          action: 'SUBSCRIBE',
          entityType: 'MetaPageWebhook',
          entityId: sub.pageId,
          summary: `Attempted Meta Page leadgen subscription (success=${sub.success})`,
          after: sub,
        });
        return ok({ ok: sub.success, subscription: sub });
      } catch (err) {
        if (err instanceof MetaGraphError) {
          return ok({ ok: false, errorCode: err.code, message: err.message }, 502);
        }
        throw err;
      }
    }

    const report = await verifyMetaAccessAndSubscription();
    await auditLog({
      actorId: user.id,
      action: 'VERIFY',
      entityType: 'MetaLeadIntegration',
      entityId: 'readiness',
      summary: `Live Meta readiness check (authorized=${report.authorized}, subscribed=${report.webhookSubscribed})`,
      after: {
        authorized: report.authorized,
        pageAccessible: report.pageAccessible,
        leadFormsAccessible: report.leadFormsAccessible,
        adAccountAccessible: report.adAccountAccessible,
        webhookSubscribed: report.webhookSubscribed,
        missingPermissions: report.missingPermissions,
      },
    });
    return ok({ ok: true, report });
  } catch (e) {
    return handleApiError(e);
  }
}
