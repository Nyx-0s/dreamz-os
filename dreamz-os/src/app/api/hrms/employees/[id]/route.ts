import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ firstName: z.string().optional(), lastName: z.string().optional(), email: z.string().optional(), phone: z.string().optional(), department: z.string().optional(), designation: z.string().optional(), managerId: z.string().nullable().optional(), status: z.string().optional() });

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
    const employee = await prisma.employee.update({ where: { id: id }, data: parsed.data, select: { id:true,userId:true,employeeCode:true,firstName:true,lastName:true,email:true,phone:true,department:true,designation:true,managerId:true,orgUnitId:true,joinDate:true,status:true,createdAt:true,updatedAt:true } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'Employee', entityId: employee.id, summary: `Updated employee ${employee.firstName}`, before: { id: before.id, status: before.status, department: before.department }, after: parsed.data });
    return ok({ employee });
  } catch (e) { return handleApiError(e); }
}
