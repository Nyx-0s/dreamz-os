import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { authenticateDevice } from '@/lib/call-device-auth';
import { savePrivateFileSmart } from '@/lib/storage';
import { auditLog } from '@/lib/audit';

export async function POST(req: NextRequest) {
  try {
    const device = await authenticateDevice(req);
    if (!device) return bad('Unauthorized device', 401);
    const form = await req.formData();
    const externalId = String(form.get('externalId') || '');
    const callLogId = String(form.get('callLogId') || '');
    const file = form.get('file');
    if (!(file instanceof File)) return bad('file is required');
    if (!externalId && !callLogId) return bad('externalId or callLogId is required');

    const log = callLogId
      ? await prisma.callLog.findFirst({ where: { id: callLogId, deviceId: device.id } })
      : await prisma.callLog.findFirst({ where: { deviceId: device.id, externalId } });
    if (!log) return bad('Call log not found', 404);

    const bytes = Buffer.from(await file.arrayBuffer());
    const max = 25 * 1024 * 1024; // 25MB
    if (bytes.length > max) return bad('Recording too large (max 25MB)', 413);
    const saved = await savePrivateFileSmart(bytes, file.name || 'recording.bin');

    const updated = await prisma.callLog.update({
      where: { id: log.id },
      data: {
        recordingStorageKey: saved.storageKey,
        recordingFileName: file.name || 'recording',
        recordingMimeType: file.type || 'application/octet-stream',
        recordingSizeBytes: bytes.length,
      },
    });

    await auditLog({
      actorId: device.employee.userId || null,
      action: 'UPLOAD',
      entityType: 'CallRecording',
      entityId: updated.id,
      summary: `Uploaded call recording for ${updated.phoneNumber}`,
      after: { callLogId: updated.id, fileName: updated.recordingFileName, sizeBytes: updated.recordingSizeBytes },
    });

    return ok({ ok: true, callLogId: updated.id, recording: { fileName: updated.recordingFileName, sizeBytes: updated.recordingSizeBytes } });
  } catch (e) { return handleApiError(e); }
}
