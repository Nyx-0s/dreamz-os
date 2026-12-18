import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
vi.mock('next-auth', () => ({ getServerSession: vi.fn(async () => null) }));

let dbAvailable = true;
const ENV_KEYS = ['GOOGLE_ADS_LEAD_FORM_KEY', 'META_VERIFY_TOKEN', 'META_APP_SECRET', 'META_PAGE_ACCESS_TOKEN', 'AI_CALL_PROVIDER_URL', 'AI_CALL_API_KEY', 'AI_CALL_WEBHOOK_SECRET', 'LEAD_INTAKE_VERTICAL', 'LEAD_INTAKE_OWNER_EMAIL'] as const;
const savedEnv: Record<string, string | undefined> = {};
const stamp = Date.now().toString(36);
const leadIds: string[] = [];
const personIds: string[] = [];
const requestIds: string[] = [];
const externalIds: string[] = [];
let ownerId = '';

function setEnv(key: string, value: string) { process.env[key] = value; }

async function cleanup() {
  if (!dbAvailable) return;
  const ids = [...leadIds];
  if (ids.length) {
    for (const id of ids) await prisma.notification.deleteMany({ where: { meta: { path: ['leadId'], equals: id } } }).catch(() => null);
    await prisma.interaction.deleteMany({ where: { leadId: { in: ids } } });
  }
  if (requestIds.length) await prisma.aiCallRequest.deleteMany({ where: { id: { in: requestIds } } });
  if (externalIds.length) await prisma.leadIntakeEvent.deleteMany({ where: { externalId: { in: externalIds } } });
  if (ids.length) await prisma.lead.deleteMany({ where: { id: { in: ids } } });
  if (personIds.length) await prisma.person.deleteMany({ where: { id: { in: personIds } } });
  const auditOr: any[] = [...ids, ...requestIds].map((id) => ({ entityId: { in: [id] } }));
  for (const id of ids) auditOr.push({ entityId: { contains: id } });
  if (auditOr.length) await prisma.auditLog.deleteMany({ where: { OR: auditOr } });
  await prisma.leadSource.deleteMany({ where: { name: { in: ['Google Ads Lead Forms', 'Meta Lead Ads'] }, leads: { none: {} } } }).catch(() => null);
  if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } }).catch(() => null);
}

beforeAll(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  try { await prisma.$queryRaw`SELECT 1`; } catch { dbAvailable = false; return; }
  // Default state for the new event rules: no saved setting (= disabled), so intake creates leads only.
  await prisma.automationRuleSetting.deleteMany({ where: { ruleId: { in: ['new_lead_whatsapp', 'new_lead_ai_call'] } } });
  // Make sure nothing from a real setup leaks into these tests.
  for (const k of ['AI_CALL_PROVIDER_URL', 'AI_CALL_API_KEY', 'AI_CALL_WEBHOOK_SECRET', 'GOOGLE_ADS_LEAD_FORM_KEY', 'META_VERIFY_TOKEN', 'META_APP_SECRET', 'META_PAGE_ACCESS_TOKEN', 'LEAD_INTAKE_VERTICAL', 'LEAD_INTAKE_OWNER_EMAIL']) delete process.env[k];
  const owner = await prisma.user.create({ data: { email: `intake-owner-${stamp}@test.local`, name: 'Intake Owner', passwordHash: 'x' } });
  ownerId = owner.id;
});

afterAll(async () => {
  await cleanup();
  await prisma.automationRuleSetting.deleteMany({ where: { ruleId: { in: ['new_lead_whatsapp', 'new_lead_ai_call'] } } }).catch(() => null);
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k] as string;
  }
  await prisma.$disconnect();
});

function formBody(obj: Record<string, string>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) sp.set(k, v);
  return sp.toString();
}
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

describe('Google Ads lead form webhook', () => {
  it('is rejected cleanly until the server key is configured', async () => { if (!dbAvailable) return;
    const { POST } = await import('../app/api/integrations/leads/google/route');
    const res = await POST(new Request('http://localhost/api/integrations/leads/google', { method: 'POST', headers: FORM, body: 'lead_id=x' }) as any);
    expect(res.status).toBe(503);
  });

  it('rejects a wrong google_key, imports once on the right key, and ignores repeats', async () => { if (!dbAvailable) return;
    setEnv('GOOGLE_ADS_LEAD_FORM_KEY', 'test-google-key');
    const { POST } = await import('../app/api/integrations/leads/google/route');
    const externalId = `test-google-${stamp}`;
    externalIds.push(externalId);
    const payload = {
      google_key: 'test-google-key', lead_id: externalId, campaign_id: 'CMP-1', gcl_id: 'gcl-1',
      'user_column_data[0][column_name]': 'FULL_NAME', 'user_column_data[0][string_value]': 'Test Google Lead',
      'user_column_data[1][column_name]': 'PHONE_NUMBER', 'user_column_data[1][string_value]': '+91 90000 00001',
      'user_column_data[2][column_name]': 'EMAIL', 'user_column_data[2][string_value]': `google-${stamp}@test.local`,
      'user_column_data[3][column_name]': 'CITY', 'user_column_data[3][string_value]': 'Rohtak',
    };
    const bad = await POST(new Request('http://localhost/api/integrations/leads/google', { method: 'POST', headers: FORM, body: formBody({ ...payload, google_key: 'wrong' }) }) as any);
    expect(bad.status).toBe(401);

    const res = await POST(new Request('http://localhost/api/integrations/leads/google', { method: 'POST', headers: FORM, body: formBody(payload) }) as any);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('OK');

    const event = await prisma.leadIntakeEvent.findUnique({ where: { provider_externalId: { provider: 'GOOGLE', externalId } } });
    expect(event?.status).toBe('IMPORTED');
    expect(event?.leadId).toBeTruthy();
    leadIds.push(event!.leadId!);
    const lead = await prisma.lead.findUnique({ where: { id: event!.leadId! }, include: { person: true, source: true } });
    expect(lead?.externalRef).toBe(`google:${externalId}`);
    expect(lead?.source?.name).toBe('Google Ads Lead Forms');
    expect(lead?.status).toBe('NEW');
    expect(lead?.vertical).toBe('GENERAL');
    expect(lead?.person.firstName).toBe('Test');
    expect(lead?.person.lastName).toBe('Google Lead');
    expect(lead?.person.phone).toBe('9000000001');
    expect(lead?.notes).toContain('Google Ads Lead Forms');
    expect(lead?.notes).toContain('city Rohtak');
    personIds.push(lead!.personId);

    // Same lead_id delivered again -> still 200 OK, no second lead, still one IMPORTED event.
    const again = await POST(new Request('http://localhost/api/integrations/leads/google', { method: 'POST', headers: FORM, body: formBody(payload) }) as any);
    expect(again.status).toBe(200);
    expect(await prisma.lead.count({ where: { externalRef: `google:${externalId}` } })).toBe(1);
    expect(await prisma.leadIntakeEvent.count({ where: { externalId } })).toBe(1);
  });

  it('records a failure (no lead) when the form has neither phone nor email', async () => { if (!dbAvailable) return;
    setEnv('GOOGLE_ADS_LEAD_FORM_KEY', 'test-google-key');
    const { POST } = await import('../app/api/integrations/leads/google/route');
    const externalId = `test-google-empty-${stamp}`;
    externalIds.push(externalId);
    const res = await POST(new Request('http://localhost/api/integrations/leads/google', { method: 'POST', headers: FORM, body: formBody({ google_key: 'test-google-key', lead_id: externalId, 'user_column_data[0][column_name]': 'FULL_NAME', 'user_column_data[0][string_value]': 'No Contact' }) }) as any);
    expect(res.status).toBe(200);
    const event = await prisma.leadIntakeEvent.findUnique({ where: { provider_externalId: { provider: 'GOOGLE', externalId } } });
    expect(event?.status).toBe('FAILED');
    expect(event?.leadId).toBeNull();
    expect(event?.detail).toContain('no phone number or email');
  });
});

describe('Meta Lead Ads webhook', () => {
  it('answers the verification handshake only with the right token', async () => { if (!dbAvailable) return;
    const { GET } = await import('../app/api/integrations/leads/meta/route');
    const call = (qs: string) => GET(new Request(`http://localhost/api/integrations/leads/meta?${qs}`) as any);
    expect((await call('hub.mode=subscribe&hub.verify_token=abc&hub.challenge=c')).status).toBe(503);
    setEnv('META_VERIFY_TOKEN', 'verify-me');
    const ok = await call('hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=challenge-123');
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('challenge-123');
    expect((await call('hub.mode=subscribe&hub.verify_token=nope&hub.challenge=c')).status).toBe(403);
  });

  it('rejects an unsigned or wrongly signed delivery, then imports a signed leadgen with answers', async () => { if (!dbAvailable) return;
    setEnv('META_VERIFY_TOKEN', 'verify-me');
    const { POST } = await import('../app/api/integrations/leads/meta/route');
    const externalId = `test-meta-${stamp}`;
    externalIds.push(externalId);
    const body = JSON.stringify({
      object: 'page',
      entry: [{ id: 'page-1', changes: [{ field: 'leadgen', value: { leadgen_id: externalId, form_id: 'FORM-7', ad_id: 'AD-3', campaign_id: 'CAMP-2', field_data: [
        { name: 'full_name', values: ['Meta Test'] }, { name: 'phone_number', values: ['+91 90000 00002'] }, { name: 'email', values: [`meta-${stamp}@test.local`] },
      ] } }] }],
    });
    const signed = (secret: string, raw: string) => 'sha256=' + crypto.createHmac('sha256', secret).update(raw, 'utf8').digest('hex');

    // No app secret configured yet
    expect((await POST(new Request('http://localhost/api/integrations/leads/meta', { method: 'POST', headers: { 'x-hub-signature-256': 'sha256=deadbeef' }, body }) as any)).status).toBe(503);
    setEnv('META_APP_SECRET', 'meta-app-secret');
    expect((await POST(new Request('http://localhost/api/integrations/leads/meta', { method: 'POST', headers: { 'x-hub-signature-256': signed('wrong-secret', body) }, body }) as any)).status).toBe(401);
    expect((await POST(new Request('http://localhost/api/integrations/leads/meta', { method: 'POST', headers: {}, body }) as any)).status).toBe(401);

    const res = await POST(new Request('http://localhost/api/integrations/leads/meta', { method: 'POST', headers: { 'x-hub-signature-256': signed('meta-app-secret', body) }, body }) as any);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.received).toBe(1);
    expect(json.results[0]).toMatchObject({ leadgenId: externalId, status: 'IMPORTED' });

    const lead = await prisma.lead.findFirst({ where: { externalRef: `meta:${externalId}` }, include: { person: true, source: true } });
    expect(lead?.source?.name).toBe('Meta Lead Ads');
    expect(lead?.person.firstName).toBe('Meta');
    expect(lead?.person.lastName).toBe('Test');
    expect(lead?.person.phone).toBe('9000000002');
    expect(lead?.notes).toContain('campaign CAMP-2');
    leadIds.push(lead!.id); personIds.push(lead!.personId);

    // A leadgen_id without answers and without a Page token is stored as "needs credentials", not invented.
    const idOnly = `test-meta-idonly-${stamp}`;
    externalIds.push(idOnly);
    const body2 = JSON.stringify({ entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: idOnly } }] }] });
    const res2 = await POST(new Request('http://localhost/api/integrations/leads/meta', { method: 'POST', headers: { 'x-hub-signature-256': signed('meta-app-secret', body2) }, body: body2 }) as any);
    expect(res2.status).toBe(200);
    expect((await res2.json()).results[0].status).toBe('NEEDS_CREDENTIALS');
    const ev2 = await prisma.leadIntakeEvent.findUnique({ where: { provider_externalId: { provider: 'META', externalId: idOnly } } });
    expect(ev2?.status).toBe('NEEDS_CREDENTIALS');
    expect(ev2?.leadId).toBeNull();
  });
});

describe('AI qualification call pipeline', () => {
  async function makeLead(tag: string, status = 'NEW') {
    const person = await prisma.person.create({ data: { firstName: tag, lastName: 'AiTest', phone: `9${Math.floor(100000000 + Math.random() * 899999999)}` } });
    personIds.push(person.id);
    const lead = await prisma.lead.create({ data: { personId: person.id, ownerId, vertical: 'GENERAL', status: status as any, interestedService: 'IELTS' } });
    leadIds.push(lead.id);
    return lead;
  }

  it('stores a NOT_CONFIGURED request when no AI provider is connected (no fake calls)', async () => { if (!dbAvailable) return;
    const { requestAiCall } = await import('./ai-call');
    const lead = await makeLead('NoProvider');
    const r = await requestAiCall(lead.id);
    expect(r.ok).toBe(false);
    expect(r.status).toBe('NOT_CONFIGURED');
    requestIds.push(r.requestId!);
    const req = await prisma.aiCallRequest.findUnique({ where: { id: r.requestId! } });
    expect(req?.status).toBe('NOT_CONFIGURED');
    expect(req?.error).toContain('AI_CALL_PROVIDER_URL');
    expect((await prisma.lead.findUnique({ where: { id: lead.id } }))?.aiCallStatus).toBe('NOT_CONFIGURED');
    // No provider configured -> calling again does not create another request.
    const again = await requestAiCall(lead.id);
    expect(again.skipped).toBe(true);
    expect(await prisma.aiCallRequest.count({ where: { leadId: lead.id } })).toBe(1);
  });

  it('callback: secret-protected, validates input, and stores summary / intent / recording / qualification on the lead', async () => { if (!dbAvailable) return;
    const { requestAiCall } = await import('./ai-call');
    const { POST } = await import('../app/api/integrations/ai-call/callback/route');
    const lead = await makeLead('CbLead');
    const r = await requestAiCall(lead.id);
    requestIds.push(r.requestId!);

    const post = (body: any, secret?: string) => POST(new Request('http://localhost/api/integrations/ai-call/callback', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(secret ? { 'x-ai-call-secret': secret } : {}) }, body: JSON.stringify(body),
    }) as any);
    const good = { requestId: r.requestId, summary: 'Wants IELTS coaching starting January, prefers weekend batch.', requirements: 'IELTS coaching · weekend batch · starts Jan', intent: 'HIGH', score: 82, qualified: true, recordingUrl: 'https://records.example.com/call-1.mp3', durationSeconds: 125, transcript: 'AI: Hello... Customer: I need IELTS coaching' };

    expect((await post(good, 'whatever')).status).toBe(503); // no secret configured on the server yet
    setEnv('AI_CALL_WEBHOOK_SECRET', 'cb-secret');
    expect((await post(good)).status).toBe(401);
    expect((await post(good, 'wrong')).status).toBe(401);
    expect((await post({ summary: 'no id' }, 'cb-secret')).status).toBe(400);
    expect((await post({ ...good, recordingUrl: 'javascript:alert(1)' }, 'cb-secret')).status).toBe(400);
    expect((await post({ ...good, requestId: 'does-not-exist' }, 'cb-secret')).status).toBe(404);

    const okRes = await post(good, 'cb-secret');
    expect(okRes.status).toBe(200);
    const out = await okRes.json();
    expect(out).toMatchObject({ ok: true, status: 'COMPLETED', qualified: true, leadStatus: 'QUALIFIED', autoQualified: true });

    const updated = await prisma.lead.findUnique({ where: { id: lead.id } });
    expect(updated).toMatchObject({ status: 'QUALIFIED', aiQualified: true, aiIntent: 'HIGH', aiCallStatus: 'COMPLETED', score: 82 });
    expect(updated?.aiSummary).toContain('Wants IELTS coaching');
    expect(updated?.aiRequirements).toContain('weekend batch');
    expect(updated?.aiUpdatedAt).toBeTruthy();

    const req = await prisma.aiCallRequest.findUnique({ where: { id: r.requestId! } });
    expect(req).toMatchObject({ status: 'COMPLETED', intent: 'HIGH', score: 82, qualified: true, recordingUrl: 'https://records.example.com/call-1.mp3', durationSeconds: 125 });
    expect(req?.transcript).toContain('I need IELTS coaching');

    // CRM remark (comment) on the lead timeline + notification for the owner.
    const remark = await prisma.interaction.findFirst({ where: { leadId: lead.id, type: 'CALL' } });
    expect(remark?.content).toContain('Wants IELTS coaching');
    expect(remark?.content).toContain('Qualified: YES');
    expect(remark?.subject).toContain('AI qualification call');
    const note = await prisma.notification.findFirst({ where: { userId: ownerId, title: { contains: 'AI call completed' } } });
    expect(note?.body).toContain('Wants IELTS coaching');

    // A completed call is not requested again for the same lead.
    const again = await requestAiCall(lead.id);
    expect(again.skipped).toBe(true);
    expect(again.status).toBe('COMPLETED');
    expect(await prisma.aiCallRequest.count({ where: { leadId: lead.id } })).toBe(1);
  });

  it('auto-qualify only moves NEW/CONTACTED leads - a CONVERTED lead keeps its status', async () => { if (!dbAvailable) return;
    const { requestAiCall, applyAiCallResult } = await import('./ai-call');
    const lead = await makeLead('Converted', 'CONVERTED');
    const r = await requestAiCall(lead.id);
    requestIds.push(r.requestId!);
    const out = await applyAiCallResult({ requestId: r.requestId, summary: 'Already enrolled elsewhere; wants MBA guidance too.', intent: 'MEDIUM', score: 70, qualified: true });
    expect(out.ok).toBe(true);
    if (out.ok) { expect(out.autoQualified).toBe(false); expect(out.leadStatus).toBe('CONVERTED'); }
    const updated = await prisma.lead.findUnique({ where: { id: lead.id } });
    expect(updated?.status).toBe('CONVERTED');
    expect(updated?.aiQualified).toBe(true);
    expect(updated?.aiSummary).toContain('MBA guidance');
  });
});
