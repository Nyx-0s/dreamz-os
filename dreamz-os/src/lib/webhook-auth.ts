import crypto from 'crypto';

/** Constant-time comparison for short secrets/tokens (hashes both sides so lengths never leak). */
export function safeEqualText(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a ?? ''), 'utf8').digest();
  const hb = crypto.createHash('sha256').update(String(b ?? ''), 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Meta webhook signature: "sha256=" + HMAC-SHA256(raw body, app secret). */
export function metaSignature(rawBody: string, appSecret: string): string {
  return 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
}
