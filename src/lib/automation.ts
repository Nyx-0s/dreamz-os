import { prisma } from '@/lib/prisma';

export type AutomationRule = {
  id: string;
  name: string;
  enabled: boolean;
  description: string;
  trigger: 'schedule' | 'event';
  config?: Record<string, any>;
  requireApproval?: boolean;
};

export const AUTOMATION_RULES: AutomationRule[] = [
  { id: 'overdue_followup_reminder', name: 'Overdue follow-up reminder', enabled: true, trigger: 'schedule', description: 'Creates in-app notification for lead owners when follow-ups are overdue.', config: { daysOverdue: 0 } },
  { id: 'overdue_task_reminder', name: 'Overdue task reminder', enabled: true, trigger: 'schedule', description: 'Creates in-app notification for assignees when tasks are overdue.', config: {} },
  { id: 'stale_lead_alert', name: 'Stale lead alert', enabled: true, trigger: 'schedule', description: 'Alerts owners/managers about leads with no update in N days.', config: { staleDays: 3 } },
  { id: 'pending_leave_reminder', name: 'Pending leave approval reminder', enabled: true, trigger: 'schedule', description: 'Notifies HR/management about pending leave requests.', config: {} },
  { id: 'pending_refund_alert', name: 'Pending refund approval alert', enabled: true, trigger: 'schedule', description: 'Notifies finance about pending refund requests.', config: {} },
  { id: 'due_charge_reminder', name: 'Due charge reminder', enabled: true, trigger: 'schedule', description: 'Notifies finance about overdue unpaid charges.', config: {} },
  // ---- Event rules: fire the moment a lead is created (manual form, Meta Lead Ads or Google Ads). Off by default. ----
  {
    id: 'new_lead_whatsapp', name: 'New lead → WhatsApp message', enabled: false, trigger: 'event',
    description: 'The moment a lead arrives (manual, Meta or Google), sends a WhatsApp message to the lead using the official WhatsApp Business Platform. Needs WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID. A first message to someone who has not messaged us needs an approved template name below.',
    config: { message: 'Hi {name}, thank you for your enquiry with Dreamz Power. Our counsellor will call you shortly.', templateName: '', templateLang: 'en' },
  },
  {
    id: 'new_lead_ai_call', name: 'New lead → AI qualification call', enabled: false, trigger: 'event',
    description: 'The moment a lead arrives, requests an AI qualification call. The AI understands the requirements; its summary, requirements, intent, score, recording and qualified/not-qualified result come back onto the lead, and a qualified lead is moved to QUALIFIED. Needs AI_CALL_PROVIDER_URL + AI_CALL_API_KEY + AI_CALL_WEBHOOK_SECRET.',
    config: { autoQualify: true },
  },
];

function dayKey(d = new Date()) { return d.toISOString().slice(0,10); }

export async function getMergedRules(): Promise<AutomationRule[]> {
  try {
    const settings = await (prisma as any).automationRuleSetting.findMany();
    const byId = new Map(settings.map((s: any) => [s.ruleId, s]));
    return AUTOMATION_RULES.map(r => {
      const s: any = byId.get(r.id);
      if (!s) return r;
      return { ...r, enabled: !!s.enabled, requireApproval: !!s.requireApproval, config: { ...(r.config || {}), ...((s.config as any) || {}) } };
    });
  } catch {
    return AUTOMATION_RULES;
  }
}

export async function listAutomationRules() {
  const rules = await getMergedRules();
  try {
    const settings = await (prisma as any).automationRuleSetting.findMany();
    const byId = new Map(settings.map((s: any) => [s.ruleId, s]));
    return rules.map(r => ({ ...r, lastRunAt: (byId.get(r.id) as any)?.lastRunAt || null }));
  } catch { return rules; }
}

export async function upsertAutomationRuleSetting(ruleId: string, data: { enabled?: boolean; requireApproval?: boolean; config?: Record<string, any> }, userId?: string) {
  const base = AUTOMATION_RULES.find(r => r.id === ruleId);
  if (!base) throw new Error('NOT_FOUND');
  const existing = await (prisma as any).automationRuleSetting.findUnique({ where: { ruleId } }).catch(()=>null);
  const next = {
    enabled: typeof data.enabled === 'boolean' ? data.enabled : (existing?.enabled ?? base.enabled),
    requireApproval: typeof data.requireApproval === 'boolean' ? data.requireApproval : (existing?.requireApproval ?? false),
    config: data.config ?? existing?.config ?? base.config ?? {},
    updatedById: userId || null,
  };
  return (prisma as any).automationRuleSetting.upsert({
    where: { ruleId },
    update: next,
    create: { ruleId, ...next },
  });
}

async function alreadyRan(dedupeKey: string) {
  const existing = await prisma.auditLog.findFirst({ where: { action: 'AUTOMATION_RUN', entityId: dedupeKey } });
  return !!existing;
}

async function logRun(ruleId: string, dedupeKey: string, summary: string, meta?: any) {
  await prisma.auditLog.create({ data: { action: 'AUTOMATION_RUN', entityType: 'Automation', entityId: dedupeKey, summary, after: { ruleId, dedupeKey, ...(meta||{}) } as any } });
}

async function notify(userId: string | null | undefined, title: string, body: string, meta?: any) {
  if (!userId) return null;
  return prisma.notification.create({ data: { userId, channel: 'IN_APP', title, body, status: 'PENDING', meta: meta as any } });
}

export async function runAutomations(opts?: { ruleIds?: string[]; dryRun?: boolean; actorId?: string; approved?: boolean }) {
  const now = new Date();
  const today = dayKey(now);
  const results: any[] = [];
  const merged = await getMergedRules();
  const rules = merged.filter(r => r.enabled && (!opts?.ruleIds || opts.ruleIds.includes(r.id)));

  for (const rule of rules) {
    try {
      if (rule.requireApproval && !opts?.approved && !opts?.dryRun) {
        results.push({ ruleId: rule.id, skipped: true, reason: 'Approval required (run with approved=true or dryRun)' });
        continue;
      }
      if (rule.id === 'overdue_followup_reminder') {
        const items = await prisma.lead.findMany({ where: { deletedAt: null, nextFollowUpAt: { lt: now }, status: { notIn: ['CONVERTED','LOST','CLOSED'] as any } }, take: 200 });
        let count = 0;
        for (const l of items) {
          const dedupeKey = `${rule.id}:${l.id}:${today}`;
          if (await alreadyRan(dedupeKey)) continue;
          if (!opts?.dryRun) {
            await notify(l.ownerId, 'Overdue follow-up', `Lead follow-up is overdue (due ${l.nextFollowUpAt?.toLocaleDateString() || ''}).`, { leadId: l.id, ruleId: rule.id });
            await logRun(rule.id, dedupeKey, `Overdue follow-up reminder for lead ${l.id}`, { leadId: l.id });
          }
          count++;
        }
        results.push({ ruleId: rule.id, matched: items.length, actions: count, dryRun: !!opts?.dryRun });
      }

      else if (rule.id === 'overdue_task_reminder') {
        const items = await prisma.task.findMany({ where: { status: { in: ['OPEN','IN_PROGRESS'] as any }, dueAt: { lt: now } }, take: 200 });
        let count = 0;
        for (const t of items) {
          const dedupeKey = `${rule.id}:${t.id}:${today}`;
          if (await alreadyRan(dedupeKey)) continue;
          if (!opts?.dryRun) {
            await notify(t.assigneeId, 'Overdue task', `Task "${t.title}" is overdue.`, { taskId: t.id, ruleId: rule.id });
            await logRun(rule.id, dedupeKey, `Overdue task reminder ${t.id}`, { taskId: t.id });
          }
          count++;
        }
        results.push({ ruleId: rule.id, matched: items.length, actions: count, dryRun: !!opts?.dryRun });
      }

      else if (rule.id === 'stale_lead_alert') {
        const staleDays = Number(rule.config?.staleDays ?? 3);
        const cutoff = new Date(now.getTime() - staleDays*24*60*60*1000);
        const items = await prisma.lead.findMany({ where: { deletedAt: null, status: { in: ['NEW','CONTACTED'] as any }, updatedAt: { lt: cutoff } }, take: 200 });
        let count = 0;
        for (const l of items) {
          const dedupeKey = `${rule.id}:${l.id}:${today}`;
          if (await alreadyRan(dedupeKey)) continue;
          if (!opts?.dryRun) {
            await notify(l.ownerId, 'Stale lead alert', `Lead has had no update since ${l.updatedAt.toLocaleDateString()}.`, { leadId: l.id, ruleId: rule.id });
            await logRun(rule.id, dedupeKey, `Stale lead alert ${l.id}`, { leadId: l.id, staleDays });
          }
          count++;
        }
        results.push({ ruleId: rule.id, matched: items.length, actions: count, staleDays, dryRun: !!opts?.dryRun });
      }

      else if (rule.id === 'pending_leave_reminder') {
        const items = await prisma.leaveRequest.findMany({ where: { status: 'PENDING' }, include: { employee: true }, take: 200 });
        const hrUsers = await prisma.user.findMany({ where: { deletedAt: null, roles: { some: { role: { name: { in: ['HR Manager','Super Admin','MD','CEO'] } } } } }, take: 20 });
        let count = 0;
        for (const l of items) {
          for (const u of hrUsers) {
            const dedupeKey = `${rule.id}:${l.id}:${u.id}:${today}`;
            if (await alreadyRan(dedupeKey)) continue;
            if (!opts?.dryRun) {
              await notify(u.id, 'Pending leave approval', `${l.employee.firstName} ${l.employee.lastName || ''} has a pending ${l.type} leave request.`, { leaveRequestId: l.id, ruleId: rule.id });
              await logRun(rule.id, dedupeKey, `Pending leave reminder ${l.id} -> ${u.email}`, { leaveRequestId: l.id, userId: u.id });
            }
            count++;
          }
        }
        results.push({ ruleId: rule.id, matched: items.length, actions: count, dryRun: !!opts?.dryRun });
      }

      else if (rule.id === 'pending_refund_alert') {
        const items = await prisma.payment.findMany({ where: { status: 'PENDING', reference: { startsWith: 'REFUND_REQ:' } }, take: 200 });
        const financeUsers = await prisma.user.findMany({ where: { deletedAt: null, roles: { some: { role: { name: { in: ['Finance Manager','Super Admin','MD','CEO'] } } } } }, take: 20 });
        let count = 0;
        for (const p of items) {
          for (const u of financeUsers) {
            const dedupeKey = `${rule.id}:${p.id}:${u.id}:${today}`;
            if (await alreadyRan(dedupeKey)) continue;
            if (!opts?.dryRun) {
              await notify(u.id, 'Pending refund request', `Refund request ${p.reference} for amount ${Number(p.amount).toLocaleString('en-IN')} is pending approval.`, { paymentId: p.id, ruleId: rule.id });
              await logRun(rule.id, dedupeKey, `Pending refund alert ${p.id} -> ${u.email}`, { paymentId: p.id, userId: u.id });
            }
            count++;
          }
        }
        results.push({ ruleId: rule.id, matched: items.length, actions: count, dryRun: !!opts?.dryRun });
      }

      else if (rule.id === 'due_charge_reminder') {
        const items = await prisma.charge.findMany({ where: { status: { in: ['PENDING','PARTIAL'] as any }, dueDate: { lt: now } }, take: 200 });
        const financeUsers = await prisma.user.findMany({ where: { deletedAt: null, roles: { some: { role: { name: { in: ['Finance Manager','Super Admin','MD','CEO'] } } } } }, take: 20 });
        let count = 0;
        for (const c of items) {
          for (const u of financeUsers) {
            const dedupeKey = `${rule.id}:${c.id}:${u.id}:${today}`;
            if (await alreadyRan(dedupeKey)) continue;
            if (!opts?.dryRun) {
              await notify(u.id, 'Overdue charge', `Charge "${c.description}" is overdue/unpaid (status ${c.status}).`, { chargeId: c.id, ruleId: rule.id });
              await logRun(rule.id, dedupeKey, `Due charge reminder ${c.id} -> ${u.email}`, { chargeId: c.id, userId: u.id });
            }
            count++;
          }
        }
        results.push({ ruleId: rule.id, matched: items.length, actions: count, dryRun: !!opts?.dryRun });
      }

      else if (rule.id === 'new_lead_whatsapp' || rule.id === 'new_lead_ai_call') {
        // Event rules: "Run now" / "Dry run" applies the rule to leads created in the last 24 hours
        // that have not had the action yet. The live trigger is onLeadCreated() (lead intake / Create lead).
        const { runLeadEventRule } = await import('@/lib/lead-automation');
        const r = await runLeadEventRule(rule, { dryRun: !!opts?.dryRun });
        results.push(r);
      }

      else {
        results.push({ ruleId: rule.id, skipped: true, reason: 'No handler' });
      }
    } catch (err: any) {
      results.push({ ruleId: rule.id, error: err?.message || String(err) });
      await prisma.auditLog.create({ data: { action: 'AUTOMATION_ERROR', entityType: 'Automation', entityId: rule.id, summary: `Automation error: ${rule.id}`, after: { error: err?.message || String(err) } as any } }).catch(() => null);
    }
  }

  // record last run timestamp for rules that were evaluated
  try {
    for (const r of rules) {
      await (prisma as any).automationRuleSetting.upsert({
        where: { ruleId: r.id },
        update: { lastRunAt: now },
        create: { ruleId: r.id, enabled: r.enabled, requireApproval: !!r.requireApproval, config: r.config || {}, lastRunAt: now },
      });
    }
  } catch {}

  return { ranAt: now.toISOString(), results };
}
