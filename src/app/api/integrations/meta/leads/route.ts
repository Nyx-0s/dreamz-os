import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

// Meta (Facebook/Instagram) Lead Ads webhook.
// GET  -> webhook verification handshake (hub.verify_token / hub.challenge)
// POST -> leadgen events. Signature verified with META_APP_SECRET when configured.
// Fails closed: if META_APP_SECRET is missing, reject unless META_ALLOW_UNSIGNED_WEBHOOK=true (explicit non-prod opt-in).
// Field values come from the webhook payload when present; otherwise they are
// fetched from the Graph API using META_PAGE_ACCESS_TOKEN (credential-gated).

const GRAPH_VERSION = 'v21.0';
const SOURCE_NAME = 'Meta Ads';

function verifySignature(rawBody: string, header: string | null) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) {
    const allowUnsigned = process.env.META_ALLOW_UNSIGNED_WEBHOOK === 'true' && process.env.NODE_ENV !== 'production';
    return allowUnsigned;
  }
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function fetchLeadFromGraph(leadgenId: string): Promise<Record<string, any> | null> {
  const token = process.env.META_PAGE_ACCESS_TOKEN;
  if (!token) return null;
  const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${leadgenId}?access_token=${encodeURIComponent(token)}`);
  if (!res.ok) throw new Error(`Meta Graph lead fetch failed: ${res.status}`);
  return res.json();
}

function fieldMap(fieldData: Array<{ name: string; values: string[] }> | undefined) {
  const map: Record<string, string> = {};
  for (const f of fieldData || []) map[f.name.toLowerCase()] = (f.values && f.values[0]) || '';
  return map;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const expected = process.env.META_VERIFY_TOKEN;
  if (sp.get('hub.mode') === 'subscribe' && expected && sp.get('hub.verify_token') === expected) {
    return new NextResponse(sp.get('hub.challenge') || '', { status: 200 });
  }
  return new NextResponse('Forbidden', { status: 403 });
}

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit({ key: rateLimitKey(req, 'meta-webhook'), limit: 120, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const raw = await req.text();
    if (!verifySignature(raw, req.headers.get('x-hub-signature-256'))) return bad('Invalid signature', 401);
    const payload = JSON.parse(raw || '{}');

    const changes: any[] = [];
    for (const entry of payload.entry || []) for (const c of entry.changes || []) if (c.field === 'leadgen') changes.push(c.value);

    let created = 0, duplicates = 0, failed = 0;
    const source = await prisma.leadSource.upsert({ where: { name: SOURCE_NAME }, update: {}, create: { name: SOURCE_NAME } });

    for (const v of changes) {
      const leadgenId = String(v.leadgen_id || '');
      if (!leadgenId) { failed++; continue; }
      const externalRef = `meta:${leadgenId}`;
      const already = await prisma.lead.findFirst({ where: { externalRef } });
      if (already) { duplicates++; continue; }

      try {
        let fields = fieldMap(v.field_data);
        if (!Object.keys(fields).length) {
          const fetched = await fetchLeadFromGraph(leadgenId);
          fields = fieldMap(fetched?.field_data);
        }
        const phone = fields.phone_number || fields.phone || '';
        const email = fields.email || '';
        const fullName = fields.full_name || fields.name || 'Meta Lead';
        const [firstName, ...rest] = fullName.split(' ');
        if (!phone && !email) { failed++; continue; }

        let campaign = null;
        if (v.ad_name || v.campaign_name || v.form_id) {
          const name = String(v.campaign_name || v.ad_name || v.form_id);
          campaign = await prisma.campaign.findFirst({ where: { name, channel: 'Meta' } });
          if (!campaign) campaign = await prisma.campaign.create({ data: { name, channel: 'Meta' } });
        }

        let person = await prisma.person.findFirst({
          where: { deletedAt: null, OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])] },
        });
        if (!person) {
          person = await prisma.person.create({ data: { firstName: firstName || 'Meta', lastName: rest.join(' ') || null, phone: phone || null, email: email || null } });
        }

        // DB-enforced idempotency: unique externalRef (Lead.externalRef @unique). Handle race as duplicate.
        const lead = await prisma.lead.create({
          data: {
            personId: person.id,
            sourceId: source.id,
            campaignId: campaign?.id || null,
            vertical: 'GENERAL',
            status: 'NEW',
            interestedService: fields.interested_service || fields.course || fields.service || null,
            notes: `Meta lead form${v.form_id ? ` ${v.form_id}` : ''} (leadgen ${leadgenId})`,
            externalRef,
          },
        });
        await auditLog({ actorId: null, action: 'CREATE', entityType: 'Lead', entityId: lead.id, summary: `Meta lead ingested (${leadgenId})`, after: { source: SOURCE_NAME, campaign: campaign?.name || null } });
        created++;
      } catch (err: any) {
        // Prisma unique constraint violation => idempotent duplicate
        if (err?.code === 'P2002') { duplicates++; continue; }
        console.error('[meta-leads] failed', leadgenId, err);
        failed++;
      }
    }

    // Always 200 so Meta does not retry endlessly; failures are reported in the body.
    return ok({ ok: true, received: changes.length, created, duplicates, failed });
  } catch (e) { return handleApiError(e); }
}
