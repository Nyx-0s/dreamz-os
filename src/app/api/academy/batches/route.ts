import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ courseId: z.string().min(1), name: z.string().min(1), teacherId: z.string().optional().nullable(), startDate: z.string().optional(), endDate: z.string().optional(), capacity: z.coerce.number().int().optional(), scheduleNotes: z.string().optional(), status: z.string().optional() });

export async function GET() {
  try { await requirePermission('academy.*'); const batches = await prisma.batch.findMany({ orderBy: { createdAt: 'desc' }, include: { course: true, teacher: true, schedules: true, _count: { select: { enrollments: true } } } }); return ok({ batches }); }
  catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const batch = await prisma.batch.create({ data: { courseId: d.courseId, name: d.name, teacherId: d.teacherId || null, startDate: d.startDate ? new Date(d.startDate) : null, endDate: d.endDate ? new Date(d.endDate) : null, capacity: d.capacity, scheduleNotes: d.scheduleNotes, status: d.status || 'PLANNED' } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Batch', entityId: batch.id, summary: `Created batch ${batch.name}`, after: batch });
    return ok({ batch }, 201);
  } catch (e) { return handleApiError(e); }
}
