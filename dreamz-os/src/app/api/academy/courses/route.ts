import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ name: z.string().min(1), category: z.string().min(1), description: z.string().optional(), durationWeeks: z.coerce.number().int().optional(), feeAmount: z.coerce.number().optional(), isActive: z.boolean().optional() });

export async function GET() {
  try { await requirePermission('academy.*'); const courses = await prisma.course.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { batches: true } } } }); return ok({ courses }); }
  catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const course = await prisma.course.create({ data: { ...parsed.data, feeAmount: parsed.data.feeAmount as any } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Course', entityId: course.id, summary: `Created course ${course.name}`, after: course });
    return ok({ course }, 201);
  } catch (e) { return handleApiError(e); }
}
