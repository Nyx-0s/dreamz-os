import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ title: z.string().min(1), notes: z.string().optional(), required: z.boolean().optional() });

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
    const item = await prisma.documentChecklistItem.create({ data: { caseId: id, title: parsed.data.title, notes: parsed.data.notes, required: parsed.data.required ?? true } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'DocumentChecklistItem', entityId: item.id, summary: `Added checklist item ${item.title}`, after: parsed.data });
    return ok({ item }, 201);
  } catch (e) { return handleApiError(e); }
}
