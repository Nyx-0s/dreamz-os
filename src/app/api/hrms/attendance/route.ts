import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ employeeId: z.string().min(1), date: z.string().min(1), status: z.enum(['PRESENT','ABSENT','LATE','HALF_DAY','LEAVE']), remarks: z.string().optional() });

export async function GET() {
  try { await requirePermission('hrms.*'); const records = await prisma.attendanceRecord.findMany({ where: { employeeId: { not: null } }, orderBy: { date: 'desc' }, take: 200, include: { employee: true } }); return ok({ records }); }
  catch (e) { return handleApiError(e); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const record = await prisma.attendanceRecord.create({ data: { employeeId: d.employeeId, date: new Date(d.date), status: d.status, remarks: d.remarks } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'EmployeeAttendance', entityId: record.id, summary: `Marked employee attendance ${d.status}`, after: d });
    return ok({ record }, 201);
  } catch (e) { return handleApiError(e); }
}
