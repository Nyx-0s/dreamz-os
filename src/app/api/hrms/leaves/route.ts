import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, requireUser, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ employeeId: z.string().min(1), type: z.string().min(1), startDate: z.string().min(1), endDate: z.string().min(1), reason: z.string().optional() });
export async function GET(req: NextRequest) {
  try {
    await requirePermission('hrms.*');
    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get('employeeId') || undefined;
    const status = searchParams.get('status') || undefined;
    const where: any = {};
    if (employeeId) where.employeeId = employeeId;
    if (status) where.status = status;
    const leaves = await prisma.leaveRequest.findMany({ where, orderBy: { createdAt: 'desc' }, include: { employee: true }, take: 200 });
    return ok({ leaves });
  } catch (e) { return handleApiError(e); }
}
export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    // Self-service: allow employee to request leave for their own linked employee record.
    const isHr = hasPermission(user, 'hrms.*');
    if (!isHr) {
      const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
      if (!selfEmp || selfEmp.id !== d.employeeId) return bad('Forbidden', 403);
    }
    const employee = await prisma.employee.findUnique({ where: { id: d.employeeId } });
    if (!employee) return bad('Employee not found', 404);
    const leave = await prisma.leaveRequest.create({ data: { employeeId: d.employeeId, type: d.type, startDate: new Date(d.startDate), endDate: new Date(d.endDate), reason: d.reason } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'LeaveRequest', entityId: leave.id, summary: `Leave request ${d.type} for ${employee.firstName} ${employee.lastName || ''}`, after: d });
    return ok({ leave }, 201);
  } catch (e) { return handleApiError(e); }
}
