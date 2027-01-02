import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { normaliseShiftStart, parseShiftStart } from '@/lib/attendance-policy';

// Optional per-employee shift start, "HH:MM" 24h IST. Empty string / null = office default (9:00 AM).
const shiftStartSchema = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v),
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour), for example 11:30').refine((v) => parseShiftStart(v) !== null, 'Shift start must be between 04:00 and 15:00').nullable().optional(),
);
const schema = z.object({ firstName: z.string().optional(), lastName: z.string().optional(), email: z.string().optional(), phone: z.string().optional(), department: z.string().optional(), designation: z.string().optional(), managerId: z.string().nullable().optional(), shiftStart: shiftStartSchema, status: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('hrms.*');
    const { isManagerRole } = await import('@/lib/rbac');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can edit employee records', 403);
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.employee.findUnique({ where: { id: id } });
    if (!before) return bad('Not found', 404);
    const data: any = { ...parsed.data };
    if ('shiftStart' in parsed.data) data.shiftStart = normaliseShiftStart(parsed.data.shiftStart);
    const employee = await prisma.employee.update({ where: { id: id }, data, select: { id:true,userId:true,employeeCode:true,firstName:true,lastName:true,email:true,phone:true,department:true,designation:true,managerId:true,orgUnitId:true,joinDate:true,shiftStart:true,status:true,createdAt:true,updatedAt:true } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'Employee', entityId: employee.id, summary: `Updated employee ${employee.firstName}`, before: { id: before.id, status: before.status, department: before.department, shiftStart: before.shiftStart }, after: data });
    return ok({ employee });
  } catch (e) { return handleApiError(e); }
}
