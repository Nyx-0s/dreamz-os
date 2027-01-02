import { NextRequest, NextResponse } from 'next/server';
import { ok, bad, handleApiError } from '@/lib/api';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { verifyMetaWebhookChallenge, verifySignature } from '@/lib/meta/security';
import { ingestMetaWebhookPayload } from '@/lib/meta/processor';

// Meta Lead Ads webhook endpoint.
// GET  -> constant-time hub.verify_token handshake (META_WEBHOOK_VERIFY_TOKEN).
// POST -> fail-closed X-Hub-Signature-256 verification (HMAC-SHA256 via verifySignature()),
//         Page ID validation, replay/duplicate protection, durable receipt + job queue.
//         Does NOT make synchronous Meta Graph API requests.

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const result = verifyMetaWebhookChallenge(req.nextUrl.searchParams);
  if (!result.ok) {
    return new NextResponse(result.reason, { status: result.status });
  }
  return new NextResponse(result.challenge, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit({ key: rateLimitKey(req, 'meta-webhook'), limit: 120, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const rawBody = await req.text();
    const signatureHeader = req.headers.get('x-hub-signature-256');
    // Explicit fail-closed guard (also enforced inside ingestMetaWebhookPayload).
    if (!verifySignature(rawBody, signatureHeader)) {
      return bad('Invalid signature', 401);
    }

    const result = await ingestMetaWebhookPayload(rawBody, signatureHeader);
    return ok(
      {
        ok: result.httpStatus < 400,
        accepted: result.accepted,
        duplicates: result.duplicates,
        rejectedPageMismatch: result.rejectedPageMismatch,
        invalidEvents: result.invalidEvents,
        ...(result.error ? { error: result.error } : {}),
      },
      result.httpStatus,
    );
  } catch (e) {
    return handleApiError(e);
  }
}
