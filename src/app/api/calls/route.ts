import { NextRequest } from 'next/server';
import { z } from 'zod';
import { auditLog } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('calls.read').catch(async () => await requirePermission('calls.*'));
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 50)));
    const employeeId = searchParams.get('employeeId') || undefined;
    const q = searchParams.get('q') || undefined;
    const direction = searchParams.get('direction') || undefined;
    const from = searchParams.get('from');
    const to = searchParams.get('to');

    const where: any = {};
    // scope: non-manager can only see own linked employee
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
      if (!self) return ok({ calls: [], pagination: { page, limit, total: 0, pages: 0 } });
      where.employeeId = self.id;
    } else if (employeeId) {
      where.employeeId = employeeId;
    }
    if (direction) where.direction = direction;
    if (q) {
      where.OR = [
        { phoneNumber: { contains: q, mode: 'insensitive' } },
        { contactName: { contains: q, mode: 'insensitive' } },
        { employee: { firstName: { contains: q, mode: 'insensitive' } } },
        { employee: { lastName: { contains: q, mode: 'insensitive' } } },
        { employee: { employeeCode: { contains: q, mode: 'insensitive' } } },
      ];
    }
    if (from || to) {
      where.startedAt = {};
      if (from) { const d = new Date(from); if (!isNaN(d.getTime())) where.startedAt.gte = d; }
      if (to) { const d = new Date(to); if (!isNaN(d.getTime())) { d.setHours(23,59,59,999); where.startedAt.lte = d; } }
    }

    const [calls, total] = await Promise.all([
      prisma.callLog.findMany({
        where,
        include: { employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true, department: true, designation: true, phone: true, email: true } }, device: { select: { id: true, label: true, platform: true } } },
        orderBy: { startedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.callLog.count({ where }),
    ]);

    // don't expose storage keys directly; expose recording availability
    const mapped = calls.map((c: any) => ({
      id: c.id,
      employeeId: c.employeeId,
      employee: c.employee,
      device: c.device,
      direction: c.direction,
      phoneNumber: c.phoneNumber,
      contactName: c.contactName,
      startedAt: c.startedAt,
      endedAt: c.endedAt,
      durationSeconds: c.durationSeconds,
      status: c.status,
      notes: c.notes,
      hasRecording: !!c.recordingStorageKey,
      recordingFileName: c.recordingFileName,
      recordingMimeType: c.recordingMimeType,
      recordingSizeBytes: c.recordingSizeBytes,
      createdAt: c.createdAt,
    }));

    return ok({ calls: mapped, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (e) { return handleApiError(e); }
}


const createSchema = z.object({
  employeeId: z.string().min(1).optional(),
  direction: z.enum(['INBOUND','OUTBOUND','MISSED','REJECTED','UNKNOWN']).default('OUTBOUND'),
  phoneNumber: z.string().min(2).max(40),
  contactName: z.string().max(200).optional().nullable(),
  startedAt: z.string().min(1),
  endedAt: z.string().optional().nullable(),
  durationSeconds: z.number().int().min(0).max(86400).default(0),
  status: z.enum(['LOGGED','CONNECTED','MISSED','REJECTED','FAILED']).default('LOGGED'),
  notes: z.string().max(2000).optional().nullable(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('calls.manage').catch(async () => await requirePermission('calls.*'));
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    let employeeId = d.employeeId;
    const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
    if (!employeeId) {
      if (!self) return bad('employeeId is required (no linked employee for current user)');
      employeeId = self.id;
    }
    // non-manager can only create logs for own linked employee
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      if (!self || employeeId !== self.id) return bad('Forbidden', 403);
    }
    const emp = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true } });
    if (!emp) return bad('Employee not found', 404);
    const startedAt = new Date(d.startedAt);
    if (isNaN(startedAt.getTime())) return bad('Invalid startedAt');
    const endedAt = d.endedAt ? new Date(d.endedAt) : null;
    const log = await prisma.callLog.create({ data: { employeeId, direction: d.direction, phoneNumber: d.phoneNumber, contactName: d.contactName || null, startedAt, endedAt: endedAt && !isNaN(endedAt.getTime()) ? endedAt : null, durationSeconds: d.durationSeconds, status: d.status, notes: d.notes || null } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'CallLog', entityId: log.id, summary: `Manual call log ${d.direction} ${d.phoneNumber} (${d.durationSeconds}s)`, after: { employeeId, phoneNumber: d.phoneNumber, direction: d.direction, durationSeconds: d.durationSeconds } });
    return ok({ call: log }, 201);
  } catch (e) { return handleApiError(e); }
}
