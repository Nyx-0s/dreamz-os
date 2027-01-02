import type { LeadScoreResult } from '../schemas/lead-intelligence';

type LeadLike = {
  id: string;
  status: string;
  vertical: string;
  interestedService?: string | null;
  notes?: string | null;
  nextFollowUpAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  source?: { name: string } | null;
  campaign?: { name: string } | null;
  person?: { phone?: string | null; email?: string | null; city?: string | null; country?: string | null } | null;
  interactions?: Array<{ occurredAt: Date; type: string; direction?: string | null }>;
  tasks?: Array<{ status: string; dueAt?: Date | null; completedAt?: Date | null; priority?: string | null }>;
  cases?: Array<{ status: string; updatedAt: Date }>;
};

const MODEL = { name: 'dreamz-lead-baseline', version: '2026-12-16.v1', type: 'deterministic-baseline' as const };

function daysSince(d?: Date | null) {
  if (!d) return null;
  return (Date.now() - new Date(d).getTime()) / (24 * 60 * 60 * 1000);
}

export function scoreLeadDeterministic(lead: LeadLike): LeadScoreResult {
  let score = 20;
  const reasons: string[] = [];

  // Status signal
  const statusWeights: Record<string, number> = { NEW: 0, CONTACTED: 10, QUALIFIED: 25, CONVERTED: 30, LOST: -25, ARCHIVED: -30 };
  score += statusWeights[lead.status] ?? 0;
  reasons.push(`Status ${lead.status}`);

  // Contact completeness
  if (lead.person?.phone) { score += 8; reasons.push('Has phone'); }
  if (lead.person?.email) { score += 5; reasons.push('Has email'); }
  if (lead.interestedService) { score += 5; reasons.push('Interested service specified'); }

  // Engagement recency
  const lastInteraction = lead.interactions?.[0]?.occurredAt || null;
  const daysSinceInteraction = daysSince(lastInteraction);
  if (daysSinceInteraction == null) { score -= 5; reasons.push('No interactions recorded'); }
  else if (daysSinceInteraction <= 1) { score += 15; reasons.push('Interacted within 24h'); }
  else if (daysSinceInteraction <= 3) { score += 10; reasons.push('Interacted within 3 days'); }
  else if (daysSinceInteraction <= 7) { score += 5; reasons.push('Interacted within 7 days'); }
  else if (daysSinceInteraction > 14) { score -= 10; reasons.push('No interaction for 14+ days'); }

  // Follow-up discipline
  if (lead.nextFollowUpAt) {
    const daysToFollowUp = (new Date(lead.nextFollowUpAt).getTime() - Date.now()) / (24*60*60*1000);
    if (daysToFollowUp < 0) { score -= 10; reasons.push('Follow-up overdue'); }
    else if (daysToFollowUp <= 2) { score += 8; reasons.push('Follow-up scheduled soon'); }
  } else {
    score -= 3; reasons.push('No next follow-up set');
  }

  // Task signals
  const openTasks = (lead.tasks || []).filter(t => ['OPEN','IN_PROGRESS'].includes(t.status));
  const overdueTasks = openTasks.filter(t => t.dueAt && new Date(t.dueAt).getTime() < Date.now());
  if (overdueTasks.length > 0) { score -= 8; reasons.push(`${overdueTasks.length} overdue task(s)`); }
  if (openTasks.length > 0 && overdueTasks.length === 0) { score += 3; reasons.push('Has active tasks'); }

  // Case/progression
  if ((lead.cases || []).some(c => c.status === 'IN_PROGRESS' || c.status === 'OPEN')) { score += 10; reasons.push('Has active case'); }

  // Source/campaign presence (light signal only; historical model should replace this)
  if (lead.source?.name) { score += 2; reasons.push(`Source: ${lead.source.name}`); }
  if (lead.campaign?.name) { score += 2; reasons.push(`Campaign: ${lead.campaign.name}`); }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const conversionProbability = Math.max(0, Math.min(0.99, Number((score / 110).toFixed(2))));

  let priority: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
  if (score >= 70) priority = 'HIGH';
  else if (score >= 40) priority = 'MEDIUM';

  let recommendedNextAction = 'Review lead and set next follow-up.';
  if (lead.status === 'NEW') recommendedNextAction = 'Call within 24 hours, qualify intent, and set next follow-up.';
  else if (daysSinceInteraction != null && daysSinceInteraction > 7) recommendedNextAction = 'Re-engage now: call/WhatsApp and record interaction outcome.';
  else if (lead.nextFollowUpAt && new Date(lead.nextFollowUpAt).getTime() < Date.now()) recommendedNextAction = 'Complete overdue follow-up and update lead status.';
  else if (lead.status === 'QUALIFIED') recommendedNextAction = 'Move to case conversion / document checklist and confirm next milestone.';
  else if (lead.status === 'CONTACTED') recommendedNextAction = 'Qualify budget/timeline/service fit and schedule next action.';
  else if (lead.status === 'CONVERTED') recommendedNextAction = 'No sales follow-up; monitor case delivery and satisfaction.';
  else if (lead.status === 'LOST' || lead.status === 'ARCHIVED') recommendedNextAction = 'No active action; keep for analysis only.';

  return { leadId: lead.id, score, conversionProbability, priority, recommendedNextAction, reasons, model: MODEL };
}

export function summarizeLeadQuality(leads: LeadLike[]) {
  const bySource = new Map<string, { source: string; leads: number; converted: number; avgScore: number; scoreTotal: number }>();
  for (const lead of leads) {
    const name = lead.source?.name || 'Unknown';
    const row = bySource.get(name) || { source: name, leads: 0, converted: 0, avgScore: 0, scoreTotal: 0 };
    const scored = scoreLeadDeterministic(lead);
    row.leads += 1;
    row.scoreTotal += scored.score;
    if (lead.status === 'CONVERTED') row.converted += 1;
    row.avgScore = Math.round(row.scoreTotal / row.leads);
    bySource.set(name, row);
  }
  return Array.from(bySource.values()).map(({ scoreTotal, ...r }) => ({
    ...r,
    conversionRate: r.leads ? Math.round((r.converted / r.leads) * 100) : 0,
  })).sort((a,b)=>b.avgScore-a.avgScore || b.leads-a.leads);
}
