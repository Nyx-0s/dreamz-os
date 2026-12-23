import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ status: z.enum(['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE']).optional(), remarks: z.string().optional(), date: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('hrms.*');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can correct attendance records', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.attendanceRecord.findUnique({ where: { id: id } });
    if (!before) return bad('Attendance record not found', 404);
    const data: any = { ...parsed.data };
    if (data.date) data.date = new Date(data.date);
    const record = await prisma.attendanceRecord.update({ where: { id: id }, data });
    await auditLog({ actorId: user.id, action: 'UPDATE_ATTENDANCE', entityType: 'AttendanceRecord', entityId: record.id, summary: `Corrected attendance ${record.status}`, before, after: data });
    return ok({ record });
  } catch (e) { return handleApiError(e); }
}
