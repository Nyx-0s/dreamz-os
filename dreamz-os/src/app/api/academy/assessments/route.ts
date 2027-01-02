import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ enrollmentId: z.string().min(1), type: z.string().min(1), subject: z.string().optional(), score: z.coerce.number().optional(), maxScore: z.coerce.number().optional(), remarks: z.string().optional() });

export async function GET() {
  try { await requirePermission('academy.*'); const results = await prisma.assessmentResult.findMany({ orderBy: { assessedAt: 'desc' }, take: 200, include: { enrollment: { include: { person: true, batch: { include: { course: true } } } } } }); return ok({ results }); }
  catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const result = await prisma.assessmentResult.create({ data: { enrollmentId: d.enrollmentId, type: d.type, subject: d.subject, score: d.score as any, maxScore: d.maxScore as any, remarks: d.remarks } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'AssessmentResult', entityId: result.id, summary: `Added assessment ${d.type}`, after: d });
    return ok({ result }, 201);
  } catch (e) { return handleApiError(e); }
}
