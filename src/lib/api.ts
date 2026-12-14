import { NextResponse } from 'next/server';

export function ok(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function bad(message: string, status = 400, extra?: unknown) {
  return NextResponse.json({ error: message, ...(extra ? { details: extra } : {}) }, { status });
}

export function handleApiError(e: unknown) {
  const msg = e instanceof Error ? e.message : 'Internal error';
  if (msg === 'UNAUTHORIZED') return bad('Unauthorized', 401);
  if (msg === 'FORBIDDEN') return bad('Forbidden', 403);
  console.error(e);
  return bad('Internal server error', 500);
}
