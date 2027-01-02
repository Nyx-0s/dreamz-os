import NextAuth from 'next-auth';
import { authOptions } from '@/lib/auth';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const handler = NextAuth(authOptions);

async function withRateLimit(req: Request, ctx: any) {
  // Abuse protection for auth endpoints (per-IP). Shared Upstash Redis when configured, memory fallback.
  const rl = await checkRateLimit({ key: rateLimitKey(req, 'auth'), limit: 60, windowMs: 60_000 });
  if (!rl.ok) {
    return new Response(JSON.stringify({ error: 'Too many requests' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': String(Math.ceil((rl.resetAt - Date.now())/1000)) } });
  }
  return (handler as any)(req, ctx);
}

export { withRateLimit as GET, withRateLimit as POST };
