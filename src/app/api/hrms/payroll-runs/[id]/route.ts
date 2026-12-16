import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.enum(['DRAFT','PROCESSED','PAID']), notes: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('hrms.*');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can update payroll runs', 403);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.payrollRun.findUnique({ where: { id: params.id } });
    if (!before) return bad('Payroll run not found', 404);
    const run = await prisma.payrollRun.update({ where: { id: params.id }, data: { status: parsed.data.status, notes: parsed.data.notes ?? before.notes } });
    await auditLog({ actorId: user.id, action: 'UPDATE_PAYROLL_RUN', entityType: 'PayrollRun', entityId: run.id, summary: `Payroll run ${before.status} -> ${run.status}`, before, after: parsed.data });
    return ok({ run });
  } catch (e) { return handleApiError(e); }
}
