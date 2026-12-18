// AI qualification call pipeline (provider-agnostic).
//  1. requestAiCall(leadId): creates an AiCallRequest for the lead. If the AI-calling provider is
//     configured (AI_CALL_PROVIDER_URL + AI_CALL_API_KEY) the request is POSTed to the provider with
//     a callback URL; otherwise it is stored with status NOT_CONFIGURED so the owner can see exactly
//     what is missing (no fake calls, no fake summaries).
//  2. The provider calls back POST /api/integrations/ai-call/callback (protected by
//     AI_CALL_WEBHOOK_SECRET) with the summary, requirements, intent, score, recording URL and so on.
//  3. applyAiCallResult() stores the result on the request and on the lead, adds a CRM remark
//     (Interaction of type CALL), notifies the lead owner and - when the AI qualified the lead and
//     auto-qualify is on - moves a NEW/CONTACTED lead to QUALIFIED.
import { prisma } from '@/lib/prisma';

export const AI_CALL_ACTIVE = ['QUEUED', 'DISPATCHED', 'COMPLETED', 'NOT_CONFIGURED'];

export function aiCallConfig() {
  const providerUrl = (process.env.AI_CALL_PROVIDER_URL || '').trim();
  const apiKey = (process.env.AI_CALL_API_KEY || '').trim();
  const webhookSecret = (process.env.AI_CALL_WEBHOOK_SECRET || '').trim();
  return {
    providerUrl, apiKey, webhookSecret,
    configured: !!(providerUrl && apiKey),
    callbackReady: !!webhookSecret,
  };
}

export type RequestAiCallResult = {
  ok: boolean;
  requestId?: string;
  status?: 'QUEUED' | 'DISPATCHED' | 'NOT_CONFIGURED' | 'FAILED';
  skipped?: boolean;
  reason?: string;
  error?: string;
};

export async function requestAiCall(leadId: string, opts: { autoQualify?: boolean; requestedBy?: string | null } = {}): Promise<RequestAiCallResult> {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, deletedAt: null }, include: { person: true } });
  if (!lead) return { ok: false, error: 'Lead not found' };
  const phone = String(lead.person?.phone || '').trim();
  if (!phone) return { ok: false, error: 'Lead has no phone number to call' };

  const existing = await prisma.aiCallRequest.findFirst({ where: { leadId }, orderBy: { createdAt: 'desc' } });
  if (existing) {
    // One active call per lead. A NOT_CONFIGURED or FAILED request can be retried once the provider is set up.
    if (existing.status === 'QUEUED' || existing.status === 'DISPATCHED' || existing.status === 'COMPLETED') {
      return { ok: true, skipped: true, requestId: existing.id, status: existing.status as any, reason: `AI call already ${existing.status.toLowerCase()}` };
    }
    const cfgRetry = aiCallConfig();
    if (!cfgRetry.configured) {
      return { ok: false, skipped: true, requestId: existing.id, status: 'NOT_CONFIGURED', error: 'AI call provider is not configured (AI_CALL_PROVIDER_URL / AI_CALL_API_KEY missing).' };
    }
  }

  const cfg = aiCallConfig();
  const autoQualify = opts.autoQualify !== false;
  const request = existing && existing.status !== 'COMPLETED'
    ? await prisma.aiCallRequest.update({ where: { id: existing.id }, data: { status: 'QUEUED', error: null, autoQualify, requestedAt: new Date() } })
    : await prisma.aiCallRequest.create({ data: { leadId, phone, status: 'QUEUED', autoQualify } });

  if (!cfg.configured) {
    const reason = 'AI call provider is not configured (AI_CALL_PROVIDER_URL / AI_CALL_API_KEY missing).';
    await prisma.aiCallRequest.update({ where: { id: request.id }, data: { status: 'NOT_CONFIGURED', error: reason } });
    await prisma.lead.update({ where: { id: leadId }, data: { aiCallStatus: 'NOT_CONFIGURED' } });
    return { ok: false, requestId: request.id, status: 'NOT_CONFIGURED', error: reason };
  }

  const base = (process.env.APP_URL || process.env.NEXTAUTH_URL || '').replace(/\/$/, '');
  const callbackUrl = base ? `${base}/api/integrations/ai-call/callback` : '';
  try {
    const res = await fetch(cfg.providerUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: request.id,
        callbackUrl,
        lead: {
          id: lead.id,
          name: `${lead.person.firstName} ${lead.person.lastName || ''}`.trim(),
          phone,
          email: lead.person.email || null,
          vertical: lead.vertical,
          interestedService: lead.interestedService || null,
          notes: lead.notes || null,
          source: 'Dreamz OS CRM',
        },
        objective: 'Understand the customer requirements, note intent to buy, qualify the lead. Reply to callbackUrl with requestId, summary, requirements, intent, score (0-100), qualified (true/false), recordingUrl, transcript, durationSeconds, status.',
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = String(data?.error?.message || data?.error || `Provider error (${res.status})`).slice(0, 400);
      await prisma.aiCallRequest.update({ where: { id: request.id }, data: { status: 'FAILED', error: err } });
      await prisma.lead.update({ where: { id: leadId }, data: { aiCallStatus: 'FAILED' } });
      return { ok: false, requestId: request.id, status: 'FAILED', error: err };
    }
    const externalId = data?.externalId || data?.callId || data?.id || null;
    await prisma.aiCallRequest.update({ where: { id: request.id }, data: { status: 'DISPATCHED', externalId: externalId ? String(externalId).slice(0, 160) : null, provider: data?.provider ? String(data.provider).slice(0, 80) : null } });
    await prisma.lead.update({ where: { id: leadId }, data: { aiCallStatus: 'DISPATCHED' } });
    await prisma.auditLog.create({ data: { actorId: opts.requestedBy || null, action: 'AI_CALL_REQUEST', entityType: 'AiCallRequest', entityId: request.id, summary: `AI qualification call requested for lead ${leadId}`, after: { leadId, requestId: request.id, status: 'DISPATCHED', externalId } } });
    return { ok: true, requestId: request.id, status: 'DISPATCHED' };
  } catch (e: any) {
    const err = e?.name === 'TimeoutError' ? 'AI call provider timed out' : (e?.message || 'AI call provider request failed');
    await prisma.aiCallRequest.update({ where: { id: request.id }, data: { status: 'FAILED', error: String(err).slice(0, 400) } });
    await prisma.lead.update({ where: { id: leadId }, data: { aiCallStatus: 'FAILED' } });
    return { ok: false, requestId: request.id, status: 'FAILED', error: String(err) };
  }
}

export type AiCallResultInput = {
  requestId?: string;
  externalId?: string;
  status?: string;
  summary?: string;
  requirements?: string;
  intent?: string;
  score?: number;
  qualified?: boolean;
  recordingUrl?: string;
  transcript?: string;
  durationSeconds?: number;
  error?: string;
};

/** Decide "AI qualified" from an explicit flag, or from the score (>= 60), or from a hot intent. */
export function deriveQualified(input: { qualified?: boolean; intent?: string | null; score?: number | null }): boolean {
  if (typeof input.qualified === 'boolean') return input.qualified;
  if (typeof input.score === 'number' && Number.isFinite(input.score)) return input.score >= 60;
  const i = String(input.intent || '').trim().toUpperCase();
  return ['HIGH', 'HOT', 'READY', 'READY_TO_BUY', 'QUALIFIED', 'STRONG'].includes(i);
}

function clip(v: unknown, max: number): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  if (!s) return undefined;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export async function applyAiCallResult(input: AiCallResultInput) {
  const request = input.requestId
    ? await prisma.aiCallRequest.findUnique({ where: { id: input.requestId } })
    : input.externalId
      ? await prisma.aiCallRequest.findFirst({ where: { externalId: input.externalId }, orderBy: { createdAt: 'desc' } })
      : null;
  if (!request) return { ok: false as const, error: 'No AI call request matches this callback (unknown requestId/externalId)' };

  const lead = await prisma.lead.findFirst({ where: { id: request.leadId, deletedAt: null }, include: { person: true } });
  if (!lead) return { ok: false as const, error: 'The lead for this AI call no longer exists' };

  const failed = (input.status || '').toUpperCase() === 'FAILED';
  const now = new Date();
  if (failed) {
    const err = clip(input.error, 400) || 'AI call failed';
    await prisma.aiCallRequest.update({ where: { id: request.id }, data: { status: 'FAILED', error: err, completedAt: now } });
    await prisma.lead.update({ where: { id: lead.id }, data: { aiCallStatus: 'FAILED', aiUpdatedAt: now } });
    await prisma.auditLog.create({ data: { action: 'UPDATE', entityType: 'AiCallRequest', entityId: request.id, summary: `AI qualification call failed for lead ${lead.id}: ${err}`, after: { leadId: lead.id, status: 'FAILED', error: err } } });
    return { ok: true as const, requestId: request.id, leadId: lead.id, status: 'FAILED', error: err, leadStatus: lead.status, qualified: false };
  }

  const summary = clip(input.summary, 4000) ?? null;
  const requirements = clip(input.requirements, 4000) ?? null;
  const intent = clip(input.intent, 60) ?? null;
  const transcript = clip(input.transcript, 20000) ?? null;
  const recordingUrl = clip(input.recordingUrl, 2000) ?? null;
  const score = typeof input.score === 'number' && Number.isFinite(input.score) ? Math.max(0, Math.min(100, Math.round(input.score))) : null;
  const durationSeconds = typeof input.durationSeconds === 'number' && Number.isFinite(input.durationSeconds) ? Math.max(0, Math.round(input.durationSeconds)) : null;
  const qualified = deriveQualified({ qualified: input.qualified, intent, score });

  await prisma.aiCallRequest.update({
    where: { id: request.id },
    data: { status: 'COMPLETED', summary, requirements, intent, score, qualified, recordingUrl, transcript, durationSeconds, error: null, completedAt: now },
  });

  // Auto-qualify: only moves a fresh/contacted lead; a converted or closed lead is left alone.
  const canAutoQualify = request.autoQualify && qualified && ['NEW', 'CONTACTED'].includes(String(lead.status));
  const newStatus = canAutoQualify ? 'QUALIFIED' : lead.status;

  await prisma.lead.update({
    where: { id: lead.id },
    data: {
      aiQualified: qualified,
      aiIntent: intent,
      aiSummary: summary,
      aiRequirements: requirements,
      aiCallStatus: 'COMPLETED',
      aiUpdatedAt: now,
      score: score ?? lead.score,
      status: newStatus as any,
    },
  });

  // CRM remark/comment on the lead so the sales team reads the AI summary in the timeline.
  const lines: string[] = [];
  lines.push(`AI qualification call completed${durationSeconds != null ? ` (${Math.floor(durationSeconds / 60)}m ${durationSeconds % 60}s)` : ''}.`);
  lines.push(`Qualified: ${qualified ? 'YES' : 'NO'}${intent ? ` · Intent: ${intent}` : ''}${score != null ? ` · Score: ${score}/100` : ''}`);
  if (summary) lines.push(`Summary: ${summary}`);
  if (requirements) lines.push(`Requirements: ${requirements}`);
  if (recordingUrl) lines.push(`Recording: ${recordingUrl}`);
  const interaction = await prisma.interaction.create({
    data: { leadId: lead.id, type: 'CALL', direction: 'OUTBOUND', subject: `AI qualification call — ${qualified ? 'qualified' : 'not qualified'}`, content: lines.join('\n'), occurredAt: now },
  });

  if (lead.ownerId) {
    await prisma.notification.create({
      data: {
        userId: lead.ownerId, channel: 'IN_APP', status: 'PENDING',
        title: `AI call completed — ${lead.person.firstName} ${lead.person.lastName || ''}`.trim() + (qualified ? ' is qualified' : ' is not qualified'),
        body: summary || (requirements || 'Open the lead to see the AI summary and recording.'),
        meta: { leadId: lead.id, kind: 'ai-call', requestId: request.id, qualified } as any,
      },
    }).catch(() => null);
  }

  await prisma.auditLog.create({
    data: {
      action: 'UPDATE', entityType: 'AiCallRequest', entityId: request.id,
      summary: `AI qualification call completed for lead ${lead.id} — ${qualified ? 'qualified' : 'not qualified'}${canAutoQualify ? ' (lead marked QUALIFIED)' : ''}`,
      after: { leadId: lead.id, qualified, intent, score, status: 'COMPLETED', leadStatus: newStatus, autoQualified: canAutoQualify, interactionId: interaction.id },
    },
  });

  return { ok: true as const, requestId: request.id, leadId: lead.id, status: 'COMPLETED', qualified, leadStatus: newStatus, autoQualified: canAutoQualify, score, intent };
}
