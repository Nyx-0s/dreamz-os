import { NextRequest } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { LeadIntelligenceRequestSchema } from '@/modules/ai/schemas/lead-intelligence';
import { getScopedLeadForAI, listScopedLeadsForAI } from '@/modules/ai/security/scope';
import { scoreLeadDeterministic, summarizeLeadQuality } from '@/modules/ai/services/lead-intelligence';

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const rl = await checkRateLimit({ key: rateLimitKey(req, `ai-lead:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const { searchParams } = new URL(req.url);
    const parsed = LeadIntelligenceRequestSchema.safeParse({
      leadId: searchParams.get('leadId') || undefined,
      limit: searchParams.get('limit') ? Number(searchParams.get('limit')) : undefined,
      vertical: searchParams.get('vertical') || undefined,
      includeConverted: searchParams.get('includeConverted') === 'true',
    });
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());

    if (parsed.data.leadId) {
      const lead = await getScopedLeadForAI(user, parsed.data.leadId);
      if (!lead) return bad('Lead not found', 404);
      const result = scoreLeadDeterministic(lead as any);
      await auditLog({ actorId: user.id, action: 'AI_LEAD_SCORE', entityType: 'Lead', entityId: lead.id, summary: `AI lead score ${result.score} (${result.priority})`, after: { model: result.model, score: result.score, conversionProbability: result.conversionProbability } });
      return ok({ result });
    }

    const leads = await listScopedLeadsForAI(user, parsed.data);
    const results = leads.map((l: any) => scoreLeadDeterministic(l));
    const quality = summarizeLeadQuality(leads as any[]);
    await auditLog({ actorId: user.id, action: 'AI_LEAD_SCORE_BATCH', entityType: 'Lead', entityId: null, summary: `AI lead scoring batch (${results.length})`, after: { count: results.length, model: results[0]?.model || null } });
    return ok({ results, quality, count: results.length });
  } catch (e) { return handleApiError(e); }
}
