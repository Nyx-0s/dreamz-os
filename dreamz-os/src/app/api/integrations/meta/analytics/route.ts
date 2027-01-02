import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { getSessionUser, isManagerRole, hasPermission } from '@/lib/rbac';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { verifyIntelligenceApiKey } from '@/lib/meta/security';
import { buildMetaLeadAnalytics } from '@/lib/meta/analytics';

export const dynamic = 'force-dynamic';

/**
 * Authenticated, privacy-minimized aggregate Meta Lead Ads analytics boundary
 * for Dreamz Intelligence (strictly zero raw lead PII).
 *
 * Accepts EITHER:
 * - Service-to-service Bearer token / x-dreamz-intelligence-key (DREAMZ_INTELLIGENCE_API_KEY)
 * - Authenticated manager/admin CRM browser session
 */
export async function GET(req: NextRequest) {
  try {
    const rl = await checkRateLimit({ key: rateLimitKey(req, 'meta-analytics'), limit: 60, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    let authorized = verifyIntelligenceApiKey(req);
    if (!authorized) {
      const user = await getSessionUser();
      if (user && (isManagerRole(user) || hasPermission(user, 'reports.*') || hasPermission(user, 'settings.*'))) {
        authorized = true;
      }
    }

    if (!authorized) {
      return bad('Unauthorized', 401);
    }

    const sp = req.nextUrl.searchParams;
    const startRaw = sp.get('startDate');
    const endRaw = sp.get('endDate');
    const startDate = startRaw ? new Date(startRaw) : undefined;
    const endDate = endRaw ? new Date(endRaw) : undefined;

    if (startDate && Number.isNaN(startDate.getTime())) return bad('Invalid startDate', 400);
    if (endDate && Number.isNaN(endDate.getTime())) return bad('Invalid endDate', 400);

    const analytics = await buildMetaLeadAnalytics({ startDate, endDate });
    return ok(analytics);
  } catch (e) {
    return handleApiError(e);
  }
}
