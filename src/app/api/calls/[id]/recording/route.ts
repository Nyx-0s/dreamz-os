import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { readPrivateFileSmart } from '@/lib/storage';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('calls.read').catch(async () => await requirePermission('calls.*'));
    const log = await prisma.callLog.findUnique({ where: { id: id }, include: { employee: { select: { id: true, userId: true } } } });
    if (!log) return bad('Call log not found', 404);
    if (!isManagerRole(user) && !user.roles.includes('HR Manager') && !user.roles.includes('Super Admin')) {
      const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });
      if (!self || self.id !== log.employeeId) return bad('Forbidden', 403);
    }
    if (!log.recordingStorageKey) return bad('No recording for this call', 404);
    const file = await readPrivateFileSmart(log.recordingStorageKey);
    return new NextResponse(file.buffer, {
      headers: {
        'Content-Type': log.recordingMimeType || 'application/octet-stream',
        'Content-Disposition': 'inline; filename="' + (log.recordingFileName || 'recording') + '"',
        'Content-Length': String(file.buffer.length),
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) { return handleApiError(e); }
}
