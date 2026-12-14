import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ isActive: z.boolean().optional(), label: z.string().max(120).optional().nullable() });

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('calls.manage').catch(async () => await requirePermission('calls.*'));
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const existing = await prisma.employeeDevice.findUnique({ where: { id: params.id } });
    if (!existing) return bad('Device not found', 404);
    const data: any = {};
    if (typeof parsed.data.isActive === 'boolean') { data.isActive = parsed.data.isActive; data.revokedAt = parsed.data.isActive ? null : new Date(); }
    if (parsed.data.label !== undefined) data.label = parsed.data.label;
    const device = await prisma.employeeDevice.update({ where: { id: params.id }, data, include: { employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } } } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'EmployeeDevice', entityId: device.id, summary: 'Updated call-tracking device ' + device.id + ' (active=' + device.isActive + ')', before: { isActive: existing.isActive, revokedAt: existing.revokedAt }, after: { isActive: device.isActive, revokedAt: device.revokedAt, label: device.label } });
    return ok({ device: { id: device.id, employeeId: device.employeeId, employee: device.employee, label: device.label, platform: device.platform, tokenPrefix: device.tokenPrefix, isActive: device.isActive, lastSeenAt: device.lastSeenAt, revokedAt: device.revokedAt, createdAt: device.createdAt } });
  } catch (e) { return handleApiError(e); }
}
