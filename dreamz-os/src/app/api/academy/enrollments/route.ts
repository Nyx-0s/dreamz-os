import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ personId: z.string().min(1), batchId: z.string().min(1), status: z.string().optional(), feeAmount: z.coerce.number().optional(), notes: z.string().optional() });

export async function GET() {
  try { await requirePermission('academy.*'); const enrollments = await prisma.enrollment.findMany({ orderBy: { createdAt: 'desc' }, include: { person: true, batch: { include: { course: true } }, _count: { select: { attendance: true, assessments: true } } } }); return ok({ enrollments }); }
  catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const enrollment = await prisma.enrollment.create({ data: { personId: d.personId, batchId: d.batchId, status: d.status || 'ENROLLED', feeAmount: d.feeAmount as any, notes: d.notes } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Enrollment', entityId: enrollment.id, summary: `Enrolled person ${d.personId} in batch ${d.batchId}`, after: enrollment });
    return ok({ enrollment }, 201);
  } catch (e) { return handleApiError(e); }
}
