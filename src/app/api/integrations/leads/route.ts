import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isAdminRole, hasPermission } from '@/lib/rbac';
import { leadIntakeIntegrationStatus } from '@/lib/lead-automation';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Settings -> Lead intake: connection status (booleans only, never secret values), the webhook URLs
// to paste into Meta / Google, recent intake events and recent AI-call requests.
export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isAdminRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    const base = (process.env.APP_URL || process.env.NEXTAUTH_URL || new URL(req.url).origin).replace(/\/$/, '');
    const [events, aiCalls] = await Promise.all([
      prisma.leadIntakeEvent.findMany({
        orderBy: { createdAt: 'desc' }, take: 25,
        select: { id: true, provider: true, externalId: true, status: true, detail: true, leadId: true, createdAt: true, lead: { select: { id: true, status: true, aiQualified: true, person: { select: { firstName: true, lastName: true } } } } },
      }),
      prisma.aiCallRequest.findMany({
        orderBy: { createdAt: 'desc' }, take: 15,
        select: { id: true, leadId: true, phone: true, status: true, intent: true, score: true, qualified: true, error: true, recordingUrl: true, createdAt: true, completedAt: true, lead: { select: { id: true, status: true, person: { select: { firstName: true, lastName: true } } } } },
      }),
    ]);
    return ok({
      status: leadIntakeIntegrationStatus(),
      urls: {
        meta: `${base}/api/integrations/leads/meta`,
        google: `${base}/api/integrations/leads/google`,
        aiCallCallback: `${base}/api/integrations/ai-call/callback`,
      },
      events,
      aiCalls,
    });
  } catch (e) { return handleApiError(e); }
}
