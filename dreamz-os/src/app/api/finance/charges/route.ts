import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({ description: z.string().min(1), amount: z.coerce.number().positive(), currency: z.string().optional(), dueDate: z.string().optional(), caseId: z.string().optional(), enrollmentId: z.string().optional() });

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const rl = await checkRateLimit({ key: rateLimitKey(req, `finance-charges:${user.id}`), limit: 60, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const charges = await prisma.charge.findMany({ orderBy: { createdAt: 'desc' }, include: { allocations: { include: { payment: true } }, case: true, enrollment: { include: { person: true } } }, take: 200 });
    return ok({ charges });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('finance.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const charge = await prisma.charge.create({ data: { description: d.description, amount: d.amount as any, currency: d.currency || 'INR', dueDate: d.dueDate ? new Date(d.dueDate) : null, caseId: d.caseId || null, enrollmentId: d.enrollmentId || null } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Charge', entityId: charge.id, summary: `Created charge ${charge.description}`, after: charge });
    return ok({ charge }, 201);
  } catch (e) { return handleApiError(e); }
}
