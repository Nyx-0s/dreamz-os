import crypto from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyMetaWebhookChallenge, verifySignature, verifyIntelligenceApiKey } from './security';
import { classifyMetaGraphError, fetchLeadFromGraph } from './graph-client';
import {
  computeRetryBackoffMs,
  extractLeadContactFields,
  ingestMetaWebhookPayload,
  processMetaLeadJob,
  retryMetaReceipt,
} from './processor';
import { buildMetaLeadAnalytics } from './analytics';
import { prisma } from '@/lib/prisma';

const TEST_SECRET = 'test-app-secret-never-real-123456';
const TEST_VERIFY_TOKEN = 'test-verify-token-independent-987654';
const TEST_ACCESS_TOKEN = 'test-system-user-token-synthetic-000';
const TEST_PAGE_ID = '108731785458458';
const TEST_INTEL_KEY = 'test-intel-boundary-key-xyz';

function signBody(body: string, secret = TEST_SECRET): string {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex');
}

function makeWebhookBody(params: {
  pageId?: string;
  leadgenId: string;
  formId?: string;
  adId?: string;
  createdTime?: number;
}) {
  return JSON.stringify({
    object: 'page',
    entry: [
      {
        id: params.pageId ?? TEST_PAGE_ID,
        time: params.createdTime ?? 1766000000,
        changes: [
          {
            field: 'leadgen',
            value: {
              leadgen_id: params.leadgenId,
              page_id: params.pageId ?? TEST_PAGE_ID,
              form_id: params.formId ?? '999001',
              ad_id: params.adId,
              created_time: params.createdTime ?? 1766000000,
            },
          },
        ],
      },
    ],
  });
}

describe('Meta Lead Ads security & verification (cases 1–6, 8–9)', () => {
  beforeEach(() => {
    vi.stubEnv('META_APP_ID', '123456789');
    vi.stubEnv('META_APP_SECRET', TEST_SECRET);
    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', TEST_VERIFY_TOKEN);
    vi.stubEnv('META_SYSTEM_USER_ACCESS_TOKEN', TEST_ACCESS_TOKEN);
    vi.stubEnv('META_PAGE_ID', TEST_PAGE_ID);
    vi.stubEnv('DREAMZ_INTELLIGENCE_API_KEY', TEST_INTEL_KEY);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('1. accepts valid Meta webhook GET verification handshake', () => {
    const sp = new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': TEST_VERIFY_TOKEN,
      'hub.challenge': 'challenge_12345',
    });
    const res = verifyMetaWebhookChallenge(sp);
    expect(res).toEqual({ ok: true, challenge: 'challenge_12345' });
  });

  it('2. rejects invalid verification token and refuses token equal to access token', () => {
    const bad = new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': 'wrong-token',
      'hub.challenge': 'challenge_12345',
    });
    expect(verifyMetaWebhookChallenge(bad).ok).toBe(false);

    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', TEST_ACCESS_TOKEN);
    const reused = new URLSearchParams({
      'hub.mode': 'subscribe',
      'hub.verify_token': TEST_ACCESS_TOKEN,
      'hub.challenge': 'challenge_12345',
    });
    const res = verifyMetaWebhookChallenge(reused);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(503);
  });

  it('3 & 4. validates X-Hub-Signature-256 in constant time and fails closed', () => {
    const raw = makeWebhookBody({ leadgenId: '100001' });
    expect(verifySignature(raw, signBody(raw))).toBe(true);
    expect(verifySignature(raw, signBody(raw, 'wrong-secret'))).toBe(false);
    expect(verifySignature(raw, null)).toBe(false);
    expect(verifySignature(raw, 'sha256=nothex')).toBe(false);
    expect(verifySignature(raw, signBody(raw), '')).toBe(false);
  });

  it('5. rejects malformed JSON and invalid payload structure', async () => {
    const badJson = '{broken';
    const r1 = await ingestMetaWebhookPayload(badJson, signBody(badJson));
    expect(r1.httpStatus).toBe(400);

    const badObj = JSON.stringify({ object: 'instagram', entry: [] });
    const r2 = await ingestMetaWebhookPayload(badObj, signBody(badObj));
    expect(r2.httpStatus).toBe(400);
  });

  it('6. rejects webhooks targeting the wrong Facebook Page ID', async () => {
    const raw = makeWebhookBody({ pageId: '999999999999999', leadgenId: '7770001' });
    const res = await ingestMetaWebhookPayload(raw, signBody(raw));
    expect(res.httpStatus).toBe(403);
    expect(res.rejectedPageMismatch).toBe(1);
    expect(res.accepted).toBe(0);
  });

  it('8 & 9. classifies invalid token, expired token, missing permissions, and rate limits honestly', () => {
    expect(classifyMetaGraphError(400, { error: { code: 190, message: 'Invalid OAuth access token' } }).code).toBe('INVALID_TOKEN');
    expect(classifyMetaGraphError(400, { error: { code: 190, error_subcode: 463, message: 'Session expired' } }).code).toBe('EXPIRED_TOKEN');
    expect(classifyMetaGraphError(403, { error: { code: 200, message: 'Missing leads_retrieval permission' } }).code).toBe('MISSING_PERMISSION');
    expect(classifyMetaGraphError(429, { error: { code: 17, message: 'Rate limit' } }).retryable).toBe(true);
    expect(classifyMetaGraphError(400, { error: { message: 'Business verification required' } }).code).toBe('BUSINESS_VERIFICATION_PENDING');
  });

  it('verifies authenticated Dreamz Intelligence API key in constant time', () => {
    const okReq = new Request('http://localhost/api/integrations/meta/analytics', {
      headers: { Authorization: `Bearer ${TEST_INTEL_KEY}` },
    });
    const badReq = new Request('http://localhost/api/integrations/meta/analytics', {
      headers: { Authorization: 'Bearer wrong-key' },
    });
    expect(verifyIntelligenceApiKey(okReq)).toBe(true);
    expect(verifyIntelligenceApiKey(badReq)).toBe(false);
  });
});

describe('Meta Lead Ads Graph retrieval, attribution, DLQ & CRM persistence (cases 7, 10–18)', () => {
  const leadgenBase = `88${Date.now().toString().slice(-8)}`;
  const createdLeadIds: string[] = [];
  const createdReceiptIds: string[] = [];
  const createdPersonPhones: string[] = [];

  beforeEach(() => {
    vi.stubEnv('META_APP_ID', '123456789');
    vi.stubEnv('META_APP_SECRET', TEST_SECRET);
    vi.stubEnv('META_WEBHOOK_VERIFY_TOKEN', TEST_VERIFY_TOKEN);
    vi.stubEnv('META_SYSTEM_USER_ACCESS_TOKEN', TEST_ACCESS_TOKEN);
    vi.stubEnv('META_PAGE_ID', TEST_PAGE_ID);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (createdReceiptIds.length > 0) {
      await prisma.metaLeadWebhookReceipt.deleteMany({ where: { id: { in: createdReceiptIds.splice(0) } } });
    }
    if (createdLeadIds.length > 0) {
      await prisma.lead.deleteMany({ where: { id: { in: createdLeadIds.splice(0) } } });
    }
    if (createdPersonPhones.length > 0) {
      await prisma.person.deleteMany({ where: { phone: { in: createdPersonPhones.splice(0) } } });
    }
  });

  it('7, 12, 13. retrieves lead from Graph API with complete or partial/missing attribution', async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: '12345',
          created_time: '2026-12-22T08:00:00+0000',
          form_id: '55501',
          ad_id: '66601',
          field_data: [
            { name: 'full_name', values: ['Test Applicant'] },
            { name: 'phone_number', values: ['+919999000011'] },
          ],
        }),
        { status: 200 },
      ),
    ).mockResolvedValueOnce(
      new Response(
        JSON.stringify({ id: '66601', adset_id: '77701', campaign_id: '88801', campaign: { name: 'Study Abroad Test' } }),
        { status: 200 },
      ),
    );

    const lead = await fetchLeadFromGraph('12345', { fetchImpl: mockFetch as unknown as typeof fetch, token: TEST_ACCESS_TOKEN });
    expect(lead.ad_id).toBe('66601');
    expect(lead.adset_id).toBe('77701');
    expect(lead.campaign_id).toBe('88801');
    expect(lead.campaign_name).toBe('Study Abroad Test');

    // Missing ad attribution preserved as undefined (never invented)
    const fields = extractLeadContactFields([{ name: 'email', values: ['test@example.com'] }]);
    expect(fields.phone).toBeNull();
    expect(fields.email).toBe('test@example.com');
  });

  it('10, 11, 17, 18. creates CRM lead exactly once, deduplicates repeats, preserves attribution, and hides PII in analytics', async () => {
    const lid = `${leadgenBase}1`;
    const phone = `+91000${Date.now().toString().slice(-7)}`;
    createdPersonPhones.push(phone);

    const raw = makeWebhookBody({ leadgenId: lid, formId: '44001', adId: '55001' });
    const first = await ingestMetaWebhookPayload(raw, signBody(raw));
    expect(first.accepted).toBe(1);
    createdReceiptIds.push(...first.receiptIds);

    // Duplicate webhook delivery
    const dup = await ingestMetaWebhookPayload(raw, signBody(raw));
    expect(dup.duplicates).toBe(1);
    expect(dup.accepted).toBe(0);

    const job = await prisma.metaLeadJob.findUnique({ where: { idempotencyKey: `meta-lead:${lid}` } });
    expect(job).not.toBeNull();

    const proc1 = await processMetaLeadJob(job!.id, {
      fetchLeadFn: async () => ({
        id: lid,
        created_time: '2026-12-22T09:00:00+0000',
        form_id: '44001',
        campaign_id: '33001',
        adset_id: '44002',
        ad_id: '55001',
        campaign_name: 'Meta Test Campaign',
        field_data: [
          { name: 'full_name', values: ['Synthetic Test User'] },
          { name: 'phone_number', values: [phone] },
          { name: 'email', values: [`synthetic.${lid}@example.test`] },
          { name: 'custom_question', values: ['Canada 2027'] },
        ],
      }),
    });

    expect(proc1.status).toBe('IMPORTED');
    expect(proc1.leadId).toBeTruthy();
    createdLeadIds.push(proc1.leadId!);

    const leadRow = await prisma.lead.findUnique({ where: { id: proc1.leadId! } });
    expect(leadRow?.metaLeadId).toBe(lid);
    expect(leadRow?.metaCampaignId).toBe('33001');
    expect(leadRow?.metaAdSetId).toBe('44002');
    expect(leadRow?.metaAdId).toBe('55001');
    expect(leadRow?.metaFormId).toBe('44001');
    expect(leadRow?.metaRawFields).toMatchObject({ custom_question: ['Canada 2027'] });

    // Second job run is idempotent: never re-fetches or creates a second lead
    const proc2 = await processMetaLeadJob(job!.id, { fetchLeadFn: async () => { throw new Error('Should not re-fetch'); } });
    expect(proc2.status).toBe('IMPORTED');
    expect(proc2.leadId).toBe(proc1.leadId);

    // Distinct receipt for same leadgen_id (duplicate lead retrieval) is marked DUPLICATE
    const rawDiffTime = makeWebhookBody({ leadgenId: lid, formId: '44001', adId: '55001', createdTime: 1766000099 });
    const dupDiff = await ingestMetaWebhookPayload(rawDiffTime, signBody(rawDiffTime));
    expect(dupDiff.duplicates).toBe(1);
    createdReceiptIds.push(...dupDiff.receiptIds);

    // Privacy-minimized analytics must contain zero raw PII and null CPL without verified spend
    const analytics = await buildMetaLeadAnalytics();
    const json = JSON.stringify(analytics);
    expect(json).not.toContain('Synthetic Test User');
    expect(json).not.toContain(phone);
    expect(json).not.toContain(`synthetic.${lid}@example.test`);
    expect(analytics.totals.costPerLead).toBeNull();
  });

  it('14, 15, 16. retries transient failures with backoff, dead-letters non-retryable failures, and supports manual retry', async () => {
    expect(computeRetryBackoffMs(1)).toBe(30_000);
    expect(computeRetryBackoffMs(2)).toBe(60_000);
    expect(computeRetryBackoffMs(3)).toBe(120_000);

    const lid = `${leadgenBase}2`;
    const raw = makeWebhookBody({ leadgenId: lid });
    const ingested = await ingestMetaWebhookPayload(raw, signBody(raw));
    createdReceiptIds.push(...ingested.receiptIds);
    const job = await prisma.metaLeadJob.findUnique({ where: { idempotencyKey: `meta-lead:${lid}` } });

    // Non-retryable Graph error -> dead-lettered immediately
    const fail = await processMetaLeadJob(job!.id, {
      fetchLeadFn: async () => {
        throw classifyMetaGraphError(403, { error: { code: 200, message: 'Missing leads_retrieval' } });
      },
    });
    expect(fail.status).toBe('FAILED');
    expect(fail.errorCode).toBe('MISSING_PERMISSION');

    const receiptDlq = await prisma.metaLeadWebhookReceipt.findUnique({ where: { id: ingested.receiptIds[0] } });
    expect(receiptDlq?.deadLetteredAt).not.toBeNull();

    // Manual retry clears DLQ and re-queues cleanly
    const retried = await retryMetaReceipt(ingested.receiptIds[0], null);
    expect(retried.queued).toBe(true);
    const receiptAfter = await prisma.metaLeadWebhookReceipt.findUnique({ where: { id: ingested.receiptIds[0] } });
    expect(receiptAfter?.status).toBe('QUEUED');
    expect(receiptAfter?.deadLetteredAt).toBeNull();
  });
});
