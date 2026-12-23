import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({ isActive: z.boolean().optional(), label: z.string().max(120).optional().nullable() });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('calls.manage').catch(async () => await requirePermission('calls.*'));
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `calls-device:${user.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const existing = await prisma.employeeDevice.findUnique({ where: { id: id } });
    if (!existing) return bad('Device not found', 404);
    const { isManagerRole } = await import('@/lib/rbac');
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
      if (!self || self.id !== existing.employeeId) return bad('Forbidden', 403);
    }
    const data: any = {};
    if (typeof parsed.data.isActive === 'boolean') { data.isActive = parsed.data.isActive; data.revokedAt = parsed.data.isActive ? null : new Date(); }
    if (parsed.data.label !== undefined) data.label = parsed.data.label;
    const device = await prisma.employeeDevice.update({ where: { id: id }, data, include: { employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } } } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'EmployeeDevice', entityId: device.id, summary: 'Updated call-tracking device ' + device.id + ' (active=' + device.isActive + ')', before: { isActive: existing.isActive, revokedAt: existing.revokedAt }, after: { isActive: device.isActive, revokedAt: device.revokedAt, label: device.label } });
    return ok({ device: { id: device.id, employeeId: device.employeeId, employee: device.employee, label: device.label, platform: device.platform, tokenPrefix: device.tokenPrefix, isActive: device.isActive, lastSeenAt: device.lastSeenAt, revokedAt: device.revokedAt, createdAt: device.createdAt } });
  } catch (e) { return handleApiError(e); }
}
