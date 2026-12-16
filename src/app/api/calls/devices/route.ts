import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { generateDeviceToken } from '@/lib/call-device-auth';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const createSchema = z.object({
  employeeId: z.string().min(1),
  label: z.string().max(120).optional(),
  platform: z.string().max(40).optional().default('ANDROID'),
  deviceIdentifier: z.string().max(200).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('calls.read').catch(async () => await requirePermission('calls.*'));
    const { searchParams } = new URL(req.url);
    const employeeId = searchParams.get('employeeId') || undefined;
    const where: any = {};
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
      if (!self) return ok({ devices: [] });
      where.employeeId = self.id;
    } else if (employeeId) {
      where.employeeId = employeeId;
    }
    const devices = await prisma.employeeDevice.findMany({
      where,
      include: { employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true, department: true, designation: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return ok({ devices: devices.map((d: any) => ({ id: d.id, employeeId: d.employeeId, employee: d.employee, label: d.label, platform: d.platform, deviceIdentifier: d.deviceIdentifier, tokenPrefix: d.tokenPrefix, isActive: d.isActive, lastSeenAt: d.lastSeenAt, revokedAt: d.revokedAt, createdAt: d.createdAt })) });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('calls.manage').catch(async () => await requirePermission('calls.*'));
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const data = parsed.data;
    // non-manager may only register a device for their own linked employee
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
      if (!self || self.id !== data.employeeId) return bad('Forbidden', 403);
    }
    const employee = await prisma.employee.findFirst({ where: { id: data.employeeId, deletedAt: null }, select: { id: true, firstName: true, lastName: true } });
    if (!employee) return bad('Employee not found', 404);

    const token = generateDeviceToken();
    const device = await prisma.employeeDevice.create({
      data: {
        employeeId: data.employeeId,
        label: data.label || null,
        platform: data.platform || 'ANDROID',
        deviceIdentifier: data.deviceIdentifier || null,
        tokenHash: token.tokenHash,
        tokenPrefix: token.tokenPrefix,
        issuedById: user.id,
        isActive: true,
      },
      include: { employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true, department: true, designation: true } } },
    });

    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'EmployeeDevice', entityId: device.id, summary: `Registered call-tracking device for ${employee.firstName} ${employee.lastName || ''}`, after: { employeeId: device.employeeId, label: device.label, platform: device.platform, tokenPrefix: device.tokenPrefix } });

    // Return raw token ONCE. It is not stored.
    return ok({ device: { id: device.id, employeeId: device.employeeId, employee: device.employee, label: device.label, platform: device.platform, deviceIdentifier: device.deviceIdentifier, tokenPrefix: device.tokenPrefix, isActive: device.isActive, createdAt: device.createdAt }, token: token.raw, warning: 'Copy this device token now. It will not be shown again.' }, 201);
  } catch (e) { return handleApiError(e); }
}
