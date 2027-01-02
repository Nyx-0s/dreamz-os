import { NextRequest, NextResponse } from 'next/server';
import { parseMetaEvents, ingestProviderLead, recordPendingIntake } from '@/lib/lead-intake';
import { safeEqualText, metaSignature } from '@/lib/webhook-auth';

export const dynamic = 'force-dynamic';

// Meta Lead Ads webhook.
//  GET  - Meta's subscription handshake: hub.mode=subscribe & hub.verify_token must equal META_VERIFY_TOKEN.
//  POST - leadgen notifications. The body is verified with X-Hub-Signature-256 using META_APP_SECRET.
//         Meta usually sends only a leadgen_id; the answers are fetched from the Graph API with
//         META_PAGE_ACCESS_TOKEN. Without that token the event is stored as NEEDS_CREDENTIALS so it is
//         visible in Settings -> Lead intake (nothing is invented).

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const mode = sp.get('hub.mode');
  const token = sp.get('hub.verify_token') || '';
  const challenge = sp.get('hub.challenge') || '';
  const expected = process.env.META_VERIFY_TOKEN || '';
  if (!expected) {
    return new Response('Meta lead intake is not configured: set META_VERIFY_TOKEN on the server.', { status: 503 });
  }
  if (mode === 'subscribe' && token && safeEqualText(token, expected)) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const appSecret = process.env.META_APP_SECRET || '';
  if (!appSecret) {
    return NextResponse.json({ error: 'Meta lead intake is not configured: set META_APP_SECRET on the server.' }, { status: 503 });
  }
  const signature = req.headers.get('x-hub-signature-256') || '';
  if (!signature || !safeEqualText(signature, metaSignature(raw, appSecret))) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let body: any;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }

  const events = parseMetaEvents(body);
  const results: any[] = [];
  for (const ev of events) {
    try {
      if (!ev.fields || Object.keys(ev.fields).length === 0) {
        const token = process.env.META_PAGE_ACCESS_TOKEN || '';
        if (!token) {
          await recordPendingIntake('META', ev.leadgenId, 'NEEDS_CREDENTIALS', 'Received a leadgen_id without answers. Set META_PAGE_ACCESS_TOKEN so Dreamz OS can fetch the lead details from Meta.', body);
          results.push({ leadgenId: ev.leadgenId, status: 'NEEDS_CREDENTIALS' });
          continue;
        }
        const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(ev.leadgenId)}?fields=id,created_time,ad_id,adset_id,campaign_id,form_id,field_data&access_token=${encodeURIComponent(token)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data?.field_data)) {
          const msg = String(data?.error?.message || `Meta Graph API error (${res.status})`).slice(0, 300);
          await recordPendingIntake('META', ev.leadgenId, 'FAILED', `Could not fetch lead details from Meta: ${msg}`, body);
          results.push({ leadgenId: ev.leadgenId, status: 'FAILED', detail: msg });
          continue;
        }
        for (const f of data.field_data) {
          const name = String(f?.name || '').trim();
          const val = Array.isArray(f?.values) ? f.values.filter((x: any) => x != null && x !== '').join(', ') : String(f?.values ?? '');
          if (name && val) ev.fields[name] = val;
        }
        if (!ev.campaignId && data?.campaign_id) ev.campaignId = String(data.campaign_id);
        if (!ev.formId && data?.form_id) ev.formId = String(data.form_id);
      }
      const r = await ingestProviderLead({
        provider: 'META', externalId: ev.leadgenId, fields: ev.fields, raw: body,
        meta: { formId: ev.formId, adId: ev.adId, campaignId: ev.campaignId },
      });
      results.push({ leadgenId: ev.leadgenId, ...r });
    } catch (e: any) {
      results.push({ leadgenId: ev.leadgenId, status: 'FAILED', detail: String(e?.message || e).slice(0, 300) });
    }
  }
  // Meta expects a 2xx quickly; per-event failures are stored in the intake log.
  return NextResponse.json({ received: events.length, results }, { status: 200 });
}
