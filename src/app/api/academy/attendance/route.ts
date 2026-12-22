import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ enrollmentId: z.string().min(1), date: z.string().min(1), status: z.enum(['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE']), remarks: z.string().optional() });

export async function GET(req: NextRequest) {
  try {
    await requirePermission('academy.*');
    const sp = new URL(req.url).searchParams;
    const batchId = sp.get('batchId') || undefined;
    const dateParam = sp.get('date') || undefined;
    if (dateParam) {
      const start = new Date(`${dateParam}T00:00:00.000Z`);
      if (Number.isNaN(start.getTime())) return bad('Invalid date', 400);
      const records = await prisma.attendanceRecord.findMany({
        where: { enrollmentId: { not: null }, date: { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) }, ...(batchId ? { enrollment: { batchId } } : {}) },
        orderBy: { createdAt: 'asc' }, take: 1000,
        include: { enrollment: { include: { person: true, batch: true } } },
      });
      return ok({ records });
    }
    const records = await prisma.attendanceRecord.findMany({
      where: { enrollmentId: { not: null }, ...(batchId ? { enrollment: { batchId } } : {}) },
      orderBy: { date: 'desc' }, take: 200,
      include: { enrollment: { include: { person: true, batch: { include: { course: true } } } } },
    });
    return ok({ records });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const record = await prisma.attendanceRecord.create({ data: { enrollmentId: d.enrollmentId, date: new Date(d.date), status: d.status, remarks: d.remarks } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'AttendanceRecord', entityId: record.id, summary: `Marked attendance ${d.status}`, after: d });
    return ok({ record }, 201);
  } catch (e) { return handleApiError(e); }
}
