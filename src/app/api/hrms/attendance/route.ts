import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ employeeId: z.string().min(1), date: z.string().min(1), status: z.enum(['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE']), remarks: z.string().optional() });

export async function GET() {
  try {
    const user = await requirePermission('hrms.*');
    const where: any = { employeeId: { not: null } };
    if (!isManagerRole(user)) {
      const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
      if (!selfEmp) return ok({ records: [] });
      where.employeeId = selfEmp.id;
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
    if (!isManagerRole(user)) return bad('Only HR managers/admins can mark attendance', 403);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const record = await prisma.attendanceRecord.create({ data: { employeeId: d.employeeId, date: new Date(d.date), status: d.status, remarks: d.remarks } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'EmployeeAttendance', entityId: record.id, summary: `Marked employee attendance ${d.status}`, after: d });
    return ok({ record }, 201);
  } catch (e) { return handleApiError(e); }
}
