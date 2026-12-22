import crypto from 'crypto';
import { getMetaRuntimeConfig } from './config';

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Constant-time HMAC-SHA256 verification of Meta's X-Hub-Signature-256 header.
 * Fails closed whenever META_APP_SECRET is missing or the header is malformed.
 */
export function verifySignature(rawBody: string, header: string | null, secretOverride?: string | null): boolean {
  const secret = secretOverride !== undefined ? secretOverride : getMetaRuntimeConfig().appSecret;
  if (!secret || !secret.trim()) return false;
  if (!header || !header.startsWith('sha256=')) return false;
  const sigHex = header.slice('sha256='.length).trim();
  if (!/^[a-fA-F0-9]{64}$/.test(sigHex)) return false;

  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return safeTimingEqual(expected.toLowerCase(), header.trim().toLowerCase());
}

/**
 * Constant-time verification of Meta webhook GET handshake.
 * Requires dedicated META_WEBHOOK_VERIFY_TOKEN independent of access token and app secret.
 */
export function verifyMetaWebhookChallenge(
  searchParams: URLSearchParams,
): { ok: true; challenge: string } | { ok: false; status: number; reason: string } {
  const mode = searchParams.get('hub.mode');
  const providedToken = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const cfg = getMetaRuntimeConfig();
  if (!cfg.webhookVerifyToken) {
    return { ok: false, status: 503, reason: 'META_WEBHOOK_VERIFY_TOKEN is not configured' };
  }
  if (!cfg.verifyTokenIndependent) {
    return { ok: false, status: 503, reason: 'META_WEBHOOK_VERIFY_TOKEN must be independent of access token and app secret' };
  }
  if (mode !== 'subscribe' || !providedToken || !challenge) {
    return { ok: false, status: 403, reason: 'Invalid verification request parameters' };
  }
  if (!safeTimingEqual(providedToken, cfg.webhookVerifyToken)) {
    return { ok: false, status: 403, reason: 'Verification token mismatch' };
  }
  return { ok: true, challenge };
}

/**
 * Constant-time verification for Dreamz Intelligence service-to-service analytics requests.
 */
export function verifyIntelligenceApiKey(req: Request): boolean {
  const expected = getMetaRuntimeConfig().intelligenceApiKey;
  if (!expected) return false;

  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice('bearer '.length).trim();
    if (token && safeTimingEqual(token, expected)) return true;
  }

  const altHeader = req.headers.get('x-dreamz-intelligence-key') || '';
  if (altHeader.trim() && safeTimingEqual(altHeader.trim(), expected)) return true;

  return false;
}

/**
 * Deterministic replay/deduplication key for webhook receipts.
 */
export function computeWebhookDedupeKey(pageId: string, leadgenId: string, rawEventTime?: string | number | null): string {
  const basis = `${pageId.trim()}:${leadgenId.trim()}:${rawEventTime ?? ''}`;
  return crypto.createHash('sha256').update(basis, 'utf8').digest('hex');
}

export function computeJobIdempotencyKey(platformLeadId: string): string {
  return `meta-lead:${platformLeadId.trim()}`;
}
