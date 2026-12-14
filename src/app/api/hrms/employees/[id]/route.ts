import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ firstName: z.string().optional(), lastName: z.string().optional(), email: z.string().optional(), phone: z.string().optional(), department: z.string().optional(), designation: z.string().optional(), managerId: z.string().nullable().optional(), status: z.string().optional() });

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('hrms.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const before = await prisma.employee.findUnique({ where: { id: params.id } });
    if (!before) return bad('Not found', 404);
    const employee = await prisma.employee.update({ where: { id: params.id }, data: parsed.data });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'Employee', entityId: employee.id, summary: `Updated employee ${employee.firstName}`, before, after: parsed.data });
    return ok({ employee });
  } catch (e) { return handleApiError(e); }
}
