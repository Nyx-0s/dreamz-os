import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  batchId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  rows: z.array(z.object({
    enrollmentId: z.string().min(1),
    status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE']),
  })).min(1).max(500),
});

/** Bulk student attendance for one batch and day. Existing records for the same student + day are updated. */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { batchId, date, rows } = parsed.data;

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(dayStart.getTime()) || dayStart.toISOString().slice(0, 10) !== date) return bad('Invalid date', 400);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { id: true, name: true } });
    if (!batch) return bad('Batch not found', 404);

    const unique = new Map<string, { enrollmentId: string; status: string }>();
    for (const r of rows) unique.set(r.enrollmentId, r);
    const wanted = Array.from(unique.values());

    const enrollments = await prisma.enrollment.findMany({ where: { id: { in: wanted.map((r) => r.enrollmentId) }, batchId }, select: { id: true } });
    const validIds = new Set(enrollments.map((e) => e.id));
    if (wanted.some((r) => !validIds.has(r.enrollmentId))) return bad('One or more students are not enrolled in this batch', 400);

    const existing = await prisma.attendanceRecord.findMany({ where: { enrollmentId: { in: Array.from(validIds) }, date: { gte: dayStart, lt: dayEnd } }, orderBy: { createdAt: 'asc' } });
    const existingByEnrollment = new Map(existing.map((rec) => [rec.enrollmentId as string, rec]));

    let created = 0, updated = 0;
    for (const r of wanted) {
      const rec = existingByEnrollment.get(r.enrollmentId);
      if (rec) {
        if (rec.status !== r.status) { await prisma.attendanceRecord.update({ where: { id: rec.id }, data: { status: r.status as any } }); updated++; }
      } else {
        await prisma.attendanceRecord.create({ data: { enrollmentId: r.enrollmentId, date: dayStart, status: r.status as any } });
        created++;
      }
    }

    await auditLog({
      actorId: user.id,
      action: 'BULK_ATTENDANCE',
      entityType: 'AttendanceRecord',
      entityId: `${batchId}:${date}`,
      summary: `Bulk attendance for batch ${batch.name} on ${date}: ${wanted.length} student(s) (${created} new, ${updated} changed)`,
      after: { batchId, date, rows: wanted, created, updated },
    });
    return ok({ batchId, date, saved: wanted.length, created, updated });
  } catch (e) { return handleApiError(e); }
}
