import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/rbac';
import { handleApiError } from '@/lib/api';
import { assertSameOrigin } from '@/lib/csrf';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { syncLegalDrive } from '@/lib/legal-drive';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Copy new or changed files from the owner's shared Google Drive folder into the private
// legal vault. Each call copies a small batch and reports `remaining`; call again until
// `done` is true. The folder id comes from configuration (never from the request).
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('admin.*');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `legal-drive-sync:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: 'Too many sync requests - wait a minute and try again.' }, { status: 429 });

    try {
      const summary = await syncLegalDrive(user.id);
      return NextResponse.json(summary);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Google Drive could not be read';
      return NextResponse.json(
        { error: `Could not read the Google Drive folder: ${msg}. Check that the folder is still shared with "Anyone with the link".` },
        { status: 502 },
      );
    }
  } catch (e) {
    return handleApiError(e);
  }
}
