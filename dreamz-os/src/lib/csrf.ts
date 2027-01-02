/**
 * Basic same-origin guard for cookie-authenticated mutating requests.
 * Use as defense-in-depth (not a full CSRF token system).
 */
export function isSameOriginRequest(req: Request): boolean {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (!origin) {
    // Non-browser/server-to-server requests may omit Origin; allow only when no cookie-based browser context is expected.
    // Callers should still require auth.
    return true;
  }
  try {
    const u = new URL(origin);
    if (host && u.host === host) return true;
    const allowed = (process.env.APP_URL || process.env.NEXTAUTH_URL || '').trim();
    if (allowed) {
      const a = new URL(allowed);
      if (u.host === a.host && u.protocol === a.protocol) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function assertSameOrigin(req: Request): void {
  if (!isSameOriginRequest(req)) {
    const err: any = new Error('Forbidden origin');
    err.status = 403;
    err.code = 'FORBIDDEN_ORIGIN';
    throw err;
  }
}
