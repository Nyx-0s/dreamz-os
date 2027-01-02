type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export type RateLimitOptions = { key: string; limit: number; windowMs: number };
export type RateLimitResult = { ok: boolean; remaining: number; resetAt: number; store: 'memory' | 'upstash' };

function checkMemory(opts: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  const b = buckets.get(opts.key);
  if (!b || b.resetAt <= now) {
    const next = { count: 1, resetAt: now + opts.windowMs };
    buckets.set(opts.key, next);
    return { ok: true, remaining: opts.limit - 1, resetAt: next.resetAt, store: 'memory' };
  }
  if (b.count >= opts.limit) return { ok: false, remaining: 0, resetAt: b.resetAt, store: 'memory' };
  b.count += 1;
  return { ok: true, remaining: Math.max(0, opts.limit - b.count), resetAt: b.resetAt, store: 'memory' };
}

async function checkUpstash(opts: RateLimitOptions): Promise<RateLimitResult | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  // Fixed-window counter using INCR + PEXPIRE. Redis-compatible via Upstash REST.
  const key = encodeURIComponent(`rl:${opts.key}`);
  const incr = await fetch(`${url}/incr/${key}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!incr.ok) throw new Error(`upstash_incr_${incr.status}`);
  const incrJson: any = await incr.json();
  const count = Number(incrJson.result || 0);
  if (count === 1) {
    await fetch(`${url}/pexpire/${key}/${opts.windowMs}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  }
  const pttlRes = await fetch(`${url}/pttl/${key}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  const pttlJson: any = pttlRes && pttlRes.ok ? await pttlRes.json() : null;
  const pttl = Number(pttlJson?.result || opts.windowMs);
  const resetAt = Date.now() + (pttl > 0 ? pttl : opts.windowMs);
  return { ok: count <= opts.limit, remaining: Math.max(0, opts.limit - count), resetAt, store: 'upstash' };
}

export async function checkRateLimit(opts: RateLimitOptions): Promise<RateLimitResult> {
  try {
    const shared = await checkUpstash(opts);
    if (shared) return shared;
  } catch {
    // fail-safe for availability: fall back to local limiter rather than taking auth/API down.
  }
  return checkMemory(opts);
}

export function rateLimitKey(req: Request, scope: string) {
  const fwd = req.headers.get('x-forwarded-for') || '';
  const ip = fwd.split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
  return `${scope}:${ip}`;
}
