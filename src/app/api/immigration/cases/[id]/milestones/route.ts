import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ name: z.string().min(1), dueDate: z.string().optional(), notes: z.string().optional(), status: z.string().optional() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('immigration.*');
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const caseRec = await prisma.caseRecord.findUnique({ where: { id: id } });
    if (!caseRec) return bad('Case not found', 404);
    assertRecordAccess(user, caseRec.ownerId);
    const d = parsed.data;
    const milestone = await prisma.applicationMilestone.create({ data: { caseId: id, name: d.name, dueDate: d.dueDate ? new Date(d.dueDate) : null, notes: d.notes, status: d.status || 'PENDING' } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'ApplicationMilestone', entityId: milestone.id, summary: `Added milestone ${milestone.name}`, after: d });
    return ok({ milestone }, 201);
  } catch (e) { return handleApiError(e); }
}
