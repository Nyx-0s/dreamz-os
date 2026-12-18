import { NextRequest, NextResponse } from 'next/server';
import { parseGoogleLeadForm, parseGoogleLeadFormJson, ingestProviderLead, type GoogleLeadForm } from '@/lib/lead-intake';
import { safeEqualText } from '@/lib/webhook-auth';

export const dynamic = 'force-dynamic';

// Google Ads lead form extension webhook.
// Google POSTs application/x-www-form-urlencoded data containing google_key, lead_id and
// user_column_data[...]. The google_key must equal GOOGLE_ADS_LEAD_FORM_KEY (the key Google Ads shows
// next to the webhook URL) - otherwise the request is rejected. Returns 200 "OK" on success.

export async function POST(req: NextRequest) {
  const expected = process.env.GOOGLE_ADS_LEAD_FORM_KEY || '';
  if (!expected) {
    return NextResponse.json({ error: 'Google Ads lead form intake is not configured: set GOOGLE_ADS_LEAD_FORM_KEY on the server.' }, { status: 503 });
  }
  const contentType = req.headers.get('content-type') || '';
  const rawText = await req.text();
  let googleKey = '';
  let form: GoogleLeadForm | null = null;

  if (contentType.includes('application/json')) {
    let body: any;
    try { body = JSON.parse(rawText); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
    googleKey = String(body?.google_key || '');
    form = parseGoogleLeadFormJson(body);
  } else {
    const sp = new URLSearchParams(rawText);
    googleKey = sp.get('google_key') || '';
    form = parseGoogleLeadForm(sp);
  }

  if (!googleKey || !safeEqualText(googleKey, expected)) {
    return NextResponse.json({ error: 'Invalid google_key' }, { status: 401 });
  }
  if (!form) return NextResponse.json({ error: 'lead_id is required' }, { status: 400 });

  const r = await ingestProviderLead({
    provider: 'GOOGLE', externalId: form.leadId, fields: form.fields, raw: rawText.slice(0, 20000),
    meta: { campaignId: form.campaignId, adId: form.adGroupId },
  });
  // Google only needs a 200 with "OK"; the outcome is visible in Settings -> Lead intake.
  if (r.status === 'FAILED') {
    return NextResponse.json({ error: r.detail }, { status: 200 });
  }
  return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } });
}
