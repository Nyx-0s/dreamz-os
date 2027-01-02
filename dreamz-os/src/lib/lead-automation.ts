// Event automations that run the moment a lead is created (manual form, Meta Lead Ads or Google Ads):
//   new_lead_whatsapp  -> send a WhatsApp message via the official WhatsApp Business Platform
//   new_lead_ai_call   -> request an AI qualification call (result comes back on the lead)
// Both are OFF by default and are enabled per rule in Settings -> Automation engine.
import { prisma } from '@/lib/prisma';
import { getMergedRules, type AutomationRule } from '@/lib/automation';
import { sendWhatsAppText, renderMessage, whatsAppConfig, phoneToWhatsAppId } from '@/lib/whatsapp';
import { requestAiCall, aiCallConfig } from '@/lib/ai-call';

export const LEAD_EVENT_RULE_IDS = ['new_lead_whatsapp', 'new_lead_ai_call'] as const;
export const DEFAULT_WHATSAPP_MESSAGE = 'Hi {name}, thank you for your enquiry with Dreamz Power. Our counsellor will call you shortly.';

type LeadWithPerson = { id: string; vertical: string; interestedService: string | null; status: string; ownerId: string | null; person: { firstName: string; lastName: string | null; phone: string | null; email: string | null } };

async function alreadyDone(ruleId: string, leadId: string) {
  const row = await prisma.auditLog.findFirst({ where: { action: 'AUTOMATION_RUN', entityType: 'Automation', entityId: `${ruleId}:${leadId}` }, select: { id: true } });
  return !!row;
}

async function logRun(ruleId: string, leadId: string, summary: string, meta?: any) {
  await prisma.auditLog.create({
    data: { action: 'AUTOMATION_RUN', entityType: 'Automation', entityId: `${ruleId}:${leadId}`, summary, after: { ruleId, leadId, ...(meta || {}) } as any },
  }).catch(() => null);
}

export type LeadActionOutcome = { kind: 'whatsapp' | 'ai_call'; outcome: 'done' | 'not_configured' | 'skipped' | 'failed'; label: string; requestId?: string };

async function whatsappAction(rule: AutomationRule, lead: LeadWithPerson): Promise<LeadActionOutcome> {
  if (await alreadyDone(rule.id, lead.id)) return { kind: 'whatsapp', outcome: 'skipped', label: 'WhatsApp already sent earlier' };
  const phone = String(lead.person.phone || '').trim();
  if (!phone) return { kind: 'whatsapp', outcome: 'skipped', label: 'No phone number on the lead' };
  const name = lead.person.firstName || 'there';
  const message = renderMessage(String(rule.config?.message || DEFAULT_WHATSAPP_MESSAGE), {
    name, phone, service: lead.interestedService || '', vertical: lead.vertical,
  });
  const templateName = String(rule.config?.templateName || '').trim();
  const res = await sendWhatsAppText(phone, message, {
    templateName: templateName || undefined,
    templateLang: String(rule.config?.templateLang || 'en'),
    templateParam: name,
  });
  if (res.ok) {
    await logRun(rule.id, lead.id, `WhatsApp message sent to lead ${lead.id} (${phoneToWhatsAppId(phone)})`, { phone: phoneToWhatsAppId(phone), messageId: res.messageId, template: templateName || null });
    return { kind: 'whatsapp', outcome: 'done', label: 'WhatsApp message sent' };
  }
  if (res.skipped) return { kind: 'whatsapp', outcome: 'not_configured', label: res.reason || 'WhatsApp is not configured' };
  await logRun(rule.id, lead.id, `WhatsApp message failed for lead ${lead.id}: ${res.error || 'unknown error'}`, { failed: true, error: res.error || null });
  return { kind: 'whatsapp', outcome: 'failed', label: `WhatsApp failed: ${res.error || 'unknown error'}` };
}

async function aiCallAction(rule: AutomationRule, lead: LeadWithPerson): Promise<LeadActionOutcome> {
  const res = await requestAiCall(lead.id, { autoQualify: rule.config?.autoQualify !== false });
  if (res.skipped) return { kind: 'ai_call', outcome: 'skipped', label: res.reason || 'AI call already requested for this lead', requestId: res.requestId };
  if (res.ok && res.status === 'DISPATCHED') {
    await logRun(rule.id, lead.id, `AI qualification call requested for lead ${lead.id}`, { requestId: res.requestId, status: 'DISPATCHED' });
    return { kind: 'ai_call', outcome: 'done', label: 'AI qualification call requested', requestId: res.requestId };
  }
  if (res.status === 'NOT_CONFIGURED') return { kind: 'ai_call', outcome: 'not_configured', label: res.error || 'AI call provider is not configured', requestId: res.requestId };
  await logRun(rule.id, lead.id, `AI qualification call failed to start for lead ${lead.id}: ${res.error || 'unknown error'}`, { requestId: res.requestId, failed: true, error: res.error || null });
  return { kind: 'ai_call', outcome: 'failed', label: `AI call failed to start: ${res.error || 'unknown error'}`, requestId: res.requestId };
}

async function runRuleForLead(rule: AutomationRule, lead: LeadWithPerson): Promise<LeadActionOutcome> {
  if (rule.id === 'new_lead_whatsapp') return whatsappAction(rule, lead);
  if (rule.id === 'new_lead_ai_call') return aiCallAction(rule, lead);
  return { kind: 'ai_call', outcome: 'skipped', label: 'Unknown event rule' };
}

/** Run enabled, approval-free event rules for one lead. Never throws. */
export async function onLeadCreated(leadId: string): Promise<{ leadId: string; outcomes: LeadActionOutcome[] }> {
  const outcomes: LeadActionOutcome[] = [];
  try {
    const lead = await prisma.lead.findFirst({ where: { id: leadId, deletedAt: null }, include: { person: true } }) as LeadWithPerson | null;
    if (!lead) return { leadId, outcomes };
    const rules = (await getMergedRules()).filter((r) => r.enabled && !r.requireApproval && (LEAD_EVENT_RULE_IDS as readonly string[]).includes(r.id));
    for (const rule of rules) {
      try { outcomes.push(await runRuleForLead(rule, lead)); }
      catch (err: any) {
        outcomes.push({ kind: rule.id === 'new_lead_whatsapp' ? 'whatsapp' : 'ai_call', outcome: 'failed', label: err?.message || String(err) });
      }
    }
  } catch { /* automation must never break lead creation */ }
  return { leadId, outcomes };
}

/**
 * Manual "Run now" / "Dry run" for an event rule from the Automation engine page: applies the rule to
 * leads created in the last 24 hours that have not had the action yet (re-sends are prevented by the
 * same dedupe records the live trigger uses).
 */
export async function runLeadEventRule(rule: AutomationRule, opts: { dryRun?: boolean } = {}) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const leads = (await prisma.lead.findMany({
    where: { deletedAt: null, createdAt: { gte: since } },
    include: { person: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })) as LeadWithPerson[];
  let wouldAct = 0;
  let actions = 0;
  const notes: string[] = [];
  let notConfigured = 0;
  let failed = 0;

  for (const lead of leads) {
    if (rule.id === 'new_lead_whatsapp') {
      if (!lead.person.phone) continue;
      if (await alreadyDone(rule.id, lead.id)) continue;
    }
    if (rule.id === 'new_lead_ai_call') {
      const existing = await prisma.aiCallRequest.findFirst({ where: { leadId: lead.id }, orderBy: { createdAt: 'desc' }, select: { status: true } });
      if (existing && ['QUEUED', 'DISPATCHED', 'COMPLETED'].includes(existing.status)) continue;
      if (existing && existing.status === 'NOT_CONFIGURED' && !aiCallConfig().configured) { notConfigured++; continue; }
    }
    if (opts.dryRun) { wouldAct++; continue; }
    const r = await runRuleForLead(rule, lead);
    if (r.outcome === 'done') { actions++; notes.push(`${lead.person.firstName}: ${r.label}`); }
    else if (r.outcome === 'not_configured') { notConfigured++; if (notes.length < 3) notes.push(`${lead.person.firstName}: ${r.label}`); }
    else if (r.outcome === 'failed') { failed++; if (notes.length < 3) notes.push(`${lead.person.firstName}: ${r.label}`); }
  }

  const detailBits: string[] = [];
  if (opts.dryRun) detailBits.push(`${wouldAct} lead${wouldAct === 1 ? '' : 's'} would be processed`);
  else detailBits.push(`${actions} done`);
  if (notConfigured) detailBits.push(`${notConfigured} not sent — ${rule.id === 'new_lead_whatsapp' ? 'WhatsApp' : 'AI call provider'} not configured`);
  if (failed) detailBits.push(`${failed} failed`);
  return {
    ruleId: rule.id,
    matched: leads.length,
    actions: opts.dryRun ? wouldAct : actions,
    wouldAct: opts.dryRun ? wouldAct : undefined,
    notConfigured: notConfigured || undefined,
    failed: failed || undefined,
    detail: detailBits.join(' · ') + (notes.length ? ` — ${notes.slice(0, 3).join('; ')}` : ''),
    dryRun: !!opts.dryRun,
  };
}

/** Connection status for the settings card (booleans only - never returns secret values). */
export function leadIntakeIntegrationStatus() {
  const wa = whatsAppConfig();
  const ai = aiCallConfig();
  return {
    meta: {
      verifyToken: !!process.env.META_VERIFY_TOKEN,
      appSecret: !!process.env.META_APP_SECRET,
      pageAccessToken: !!process.env.META_PAGE_ACCESS_TOKEN,
    },
    google: { leadFormKey: !!process.env.GOOGLE_ADS_LEAD_FORM_KEY },
    whatsapp: { configured: wa.configured, token: !!process.env.WHATSAPP_TOKEN, phoneNumberId: !!process.env.WHATSAPP_PHONE_NUMBER_ID },
    aiCall: { configured: ai.configured, providerUrl: !!ai.providerUrl, apiKey: !!ai.apiKey, webhookSecret: ai.callbackReady },
    defaultVertical: (process.env.LEAD_INTAKE_VERTICAL || 'GENERAL').trim() || 'GENERAL',
    defaultOwnerEmailSet: !!process.env.LEAD_INTAKE_OWNER_EMAIL,
  };
}
