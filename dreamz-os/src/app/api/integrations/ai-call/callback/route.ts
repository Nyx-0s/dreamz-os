import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { applyAiCallResult } from '@/lib/ai-call';
import { safeEqualText } from '@/lib/webhook-auth';

export const dynamic = 'force-dynamic';

// AI qualification call result callback. The AI-calling provider POSTs the outcome here.
// Auth: shared secret AI_CALL_WEBHOOK_SECRET in the "x-ai-call-secret" header (or "?secret=").
// Nothing is accepted until that secret is configured on the server.

const optText = (max: number) => z.preprocess((v) => (v == null ? undefined : Array.isArray(v) ? v.map(String).join('\n') : typeof v === 'object' ? JSON.stringify(v) : String(v)), z.string().max(max).optional());

const schema = z.object({
  requestId: z.string().min(1).max(80).optional(),
  externalId: z.string().min(1).max(200).optional(),
  status: z.preprocess((v) => (v == null ? undefined : String(v).toUpperCase()), z.enum(['COMPLETED', 'FAILED']).optional()),
  summary: optText(8000),
  requirements: optText(8000),
  intent: optText(120),
  score: z.preprocess((v) => (v == null || v === '' ? undefined : Number(v)), z.number().min(0).max(100).optional()),
  qualified: z.preprocess((v) => (typeof v === 'string' ? (v.toLowerCase() === 'true' ? true : v.toLowerCase() === 'false' ? false : v) : v), z.boolean().optional()),
  recordingUrl: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().max(2000).refine((u) => /^https?:\/\//i.test(u), 'recordingUrl must be http(s)').optional()),
  transcript: optText(40000),
  durationSeconds: z.preprocess((v) => (v == null || v === '' ? undefined : Number(v)), z.number().min(0).max(86400).optional()),
  error: optText(1000),
});

export async function POST(req: NextRequest) {
  const secret = process.env.AI_CALL_WEBHOOK_SECRET || '';
  if (!secret) {
    return NextResponse.json({ error: 'AI call callback is not configured: set AI_CALL_WEBHOOK_SECRET on the server.' }, { status: 503 });
  }
  const provided = req.headers.get('x-ai-call-secret') || req.headers.get('x-webhook-secret') || new URL(req.url).searchParams.get('secret') || '';
  if (!provided || !safeEqualText(provided, secret)) {
    return NextResponse.json({ error: 'Invalid callback secret' }, { status: 401 });
  }

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', issues: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  if (!d.requestId && !d.externalId) {
    return NextResponse.json({ error: 'requestId or externalId is required to match the AI call' }, { status: 400 });
  }

  try {
    const result = await applyAiCallResult(d);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 404 });
    return NextResponse.json({ ...result });
  } catch (e: any) {
    return NextResponse.json({ error: 'Could not store the AI call result' }, { status: 500 });
  }
}
