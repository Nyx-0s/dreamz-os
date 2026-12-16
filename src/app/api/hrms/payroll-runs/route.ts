import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ periodStart: z.string().min(1), periodEnd: z.string().min(1), notes: z.string().optional() });
export async function GET() {
  try {
    const user = await requirePermission('hrms.*');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can view payroll runs', 403);
    const runs = await prisma.payrollRun.findMany({ orderBy: { createdAt: 'desc' }, include: { items: { include: { employee: { select: { id:true, firstName:true, lastName:true, department:true, userId:true } }, payments: true } } }, take: 50 });
    return ok({ runs });
  } catch (e) { return handleApiError(e); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    if (!isManagerRole(user)) return bad('Only HR managers/admins can create payroll runs', 403);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const run = await prisma.payrollRun.create({ data: { periodStart: new Date(parsed.data.periodStart), periodEnd: new Date(parsed.data.periodEnd), notes: parsed.data.notes, status: 'DRAFT' } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'PayrollRun', entityId: run.id, summary: 'Created payroll run', after: run });
    return ok({ run }, 201);
  } catch (e) { return handleApiError(e); }
}
