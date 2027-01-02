import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const startSchema = z.object({ type: z.enum(['BREAK','LUNCH','PERSONAL']).default('BREAK'), notes: z.string().max(500).optional() });

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!hasPermission(user,'hrms.*') && !isManagerRole(user)) {
      const emp = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select:{id:true} });
      if (!emp) return bad('No linked employee', 403);
      const rows = await (prisma as any).breakRecord.findMany({ where: { employeeId: emp.id }, orderBy: { startedAt: 'desc' }, take: 50 });
      return ok({ breaks: rows });
    }
    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get('employeeId') || undefined;
    const rows = await (prisma as any).breakRecord.findMany({ where: employeeId ? { employeeId } : undefined, include: { employee: { select: { id:true, firstName:true, lastName:true, department:true, designation:true } } }, orderBy: { startedAt: 'desc' }, take: 200 });
    return ok({ breaks: rows });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `breaks:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const body = await req.json().catch(()=>({}));
    const parsed = startSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const emp = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select:{id:true, firstName:true, lastName:true} });
    if (!emp) return bad('No linked employee for current user', 400);
    const open = await (prisma as any).breakRecord.findFirst({ where: { employeeId: emp.id, endedAt: null } });
    if (open) return bad('You already have an active break. End it first.', 409);
    const row = await (prisma as any).breakRecord.create({ data: { employeeId: emp.id, type: parsed.data.type, notes: parsed.data.notes || null } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'BreakRecord', entityId: row.id, summary: `Break started (${parsed.data.type})`, after: { employeeId: emp.id, type: parsed.data.type } });
    return ok({ break: row }, 201);
  } catch (e) { return handleApiError(e); }
}
