import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole, isFinanceApprover } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.enum(['DRAFT','PROCESSED','PAID']), notes: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('hrms.*');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can update payroll runs', 403);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    // Owner policy: approving/processing or paying a payroll run is a financial approval — MD/CEO only.
    if (['PROCESSED', 'PAID'].includes(parsed.data.status) && !isFinanceApprover(user)) {
      return bad('Payroll approval and payment need MD/CEO approval', 403);
    }
    const before = await prisma.payrollRun.findUnique({ where: { id: id } });
    if (!before) return bad('Payroll run not found', 404);
    const run = await prisma.payrollRun.update({ where: { id: id }, data: { status: parsed.data.status, notes: parsed.data.notes ?? before.notes } });
    await auditLog({ actorId: user.id, action: 'UPDATE_PAYROLL_RUN', entityType: 'PayrollRun', entityId: run.id, summary: `Payroll run ${before.status} -> ${run.status}`, before, after: parsed.data });
    return ok({ run });
  } catch (e) { return handleApiError(e); }
}
