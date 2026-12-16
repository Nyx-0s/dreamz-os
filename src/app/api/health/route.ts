import { ok } from '@/lib/api';

export async function GET() {
  // Safe diagnostics only: no secrets, no DB writes.
  return ok({
    status: 'ok',
    service: 'dreamz-os',
    timestamp: new Date().toISOString(),
    env: process.env.NODE_ENV || 'unknown',
  });
}
