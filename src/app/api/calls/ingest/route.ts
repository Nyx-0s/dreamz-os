import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { authenticateDevice } from '@/lib/call-device-auth';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({
  externalId: z.string().min(1).max(120),
  direction: z.enum(['INBOUND','OUTBOUND','MISSED','REJECTED','UNKNOWN']).default('UNKNOWN'),
  phoneNumber: z.string().min(2).max(40),
  contactName: z.string().max(200).optional().nullable(),
  startedAt: z.string().datetime().or(z.string().min(1)),
  endedAt: z.string().datetime().optional().nullable().or(z.literal('')),
  durationSeconds: z.number().int().min(0).max(86400).default(0),
  status: z.enum(['LOGGED','CONNECTED','MISSED','REJECTED','FAILED']).default('LOGGED'),
  notes: z.string().max(2000).optional().nullable(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const device = await authenticateDevice(req);
    if (!device) return bad('Unauthorized device', 401);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `call-ingest:${device.id}`), limit: 120, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    const startedAt = new Date(d.startedAt);
    if (isNaN(startedAt.getTime())) return bad('Invalid startedAt');
    const endedAt = d.endedAt ? new Date(d.endedAt) : null;
    if (endedAt && isNaN(endedAt.getTime())) return bad('Invalid endedAt');

    const existing = await prisma.callLog.findUnique({
      where: { deviceId_externalId: { deviceId: device.id, externalId: d.externalId } },
    }).catch(() => null);

    const data = {
      employeeId: device.employeeId,
      deviceId: device.id,
      direction: d.direction,
      phoneNumber: d.phoneNumber,
      contactName: d.contactName || null,
      startedAt,
      endedAt,
      durationSeconds: d.durationSeconds,
      status: d.status,
      externalId: d.externalId,
      notes: d.notes || null,
      metadata: d.metadata as any,
    };

    const log = existing
      ? await prisma.callLog.update({ where: { id: existing.id }, data })
      : await prisma.callLog.create({ data });

    await auditLog({
      actorId: device.employee.userId || null,
      action: existing ? 'UPDATE' : 'CREATE',
      entityType: 'CallLog',
      entityId: log.id,
      summary: `${existing ? 'Updated' : 'Ingested'} ${d.direction} call ${d.phoneNumber} (${d.durationSeconds}s)`,
      after: { employeeId: device.employeeId, phoneNumber: d.phoneNumber, direction: d.direction, durationSeconds: d.durationSeconds, externalId: d.externalId },
    });

    return ok({ ok: true, callLogId: log.id, updated: !!existing });
  } catch (e) { return handleApiError(e); }
}
