import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

export async function PATCH(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requireUser();
    const row = await (prisma as any).breakRecord.findUnique({ where: { id: params.id } });
    if (!row) return bad('Not found', 404);
    const emp = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select:{id:true} });
    const canManage = hasPermission(user,'hrms.*') || isManagerRole(user);
    if (!canManage && (!emp || emp.id !== row.employeeId)) return bad('Forbidden', 403);
    if (row.endedAt) return bad('Break already ended', 400);
    const updated = await (prisma as any).breakRecord.update({ where: { id: params.id }, data: { endedAt: new Date() } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'BreakRecord', entityId: row.id, summary: 'Break ended', after: { endedAt: updated.endedAt } });
    return ok({ break: updated });
  } catch (e) { return handleApiError(e); }
}
