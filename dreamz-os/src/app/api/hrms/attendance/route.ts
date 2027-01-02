import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, scopedEmployeeIds, canManageEmployee } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ employeeId: z.string().min(1), date: z.string().min(1), status: z.enum(['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE']), remarks: z.string().optional() });

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const ids = await scopedEmployeeIds(user);
    if (ids !== null && ids.length === 0) return ok({ records: [] });
    const where: any = { employeeId: { not: null } };
    if (ids !== null) where.employeeId = { in: ids };
    // Optional day filter (YYYY-MM-DD) used by the bulk attendance grid to preload that day's picks.
    const dateParam = new URL(req.url).searchParams.get('date');
    if (dateParam) {
      const start = new Date(`${dateParam}T00:00:00.000Z`);
      if (Number.isNaN(start.getTime())) return bad('Invalid date', 400);
      where.date = { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
      return ok({ records: await prisma.attendanceRecord.findMany({ where, orderBy: { createdAt: 'asc' }, take: 1000, include: { employee: { select: { id: true, firstName: true, lastName: true, department: true } } } }) });
    }
    const records = await prisma.attendanceRecord.findMany({ where, orderBy: { date: 'desc' }, take: 200, include: { employee: { select: { id:true, firstName:true, lastName:true, department:true, designation:true, userId:true } } } });
    return ok({ records });
  } catch (e) { return handleApiError(e); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    // HR admins can mark anyone; Team Leaders only their team/department; nobody marks their own attendance here (use self check-in).
    if (!(await canManageEmployee(user, d.employeeId, { allowSelf: false }))) {
      return bad('Forbidden - you can only mark attendance for your team/department', 403);
    }
    const record = await prisma.attendanceRecord.create({ data: { employeeId: d.employeeId, date: new Date(d.date), status: d.status, remarks: d.remarks } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'EmployeeAttendance', entityId: record.id, summary: `Marked employee attendance ${d.status}`, after: d });
    return ok({ record }, 201);
  } catch (e) { return handleApiError(e); }
}
