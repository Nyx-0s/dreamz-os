import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { driveFolderUrl, legalDriveFolderId } from '@/lib/legal-vault';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Status of the Google Drive mirror: which folder is connected, when it last synced, and how
// many files the vault holds. The folder is the owner's shared Drive folder; no Google
// credentials are stored in the CRM.

export async function GET() {
  try {
    await requirePermission('admin.*');
    const folderId = legalDriveFolderId();
    const [lastSync, bySource, register] = await Promise.all([
      prisma.integrationSyncRecord.findFirst({
        where: { integration: 'LEGAL_DRIVE' },
        orderBy: { createdAt: 'desc' },
        select: { status: true, message: true, payload: true, createdAt: true },
      }),
      prisma.legalFile.groupBy({ by: ['source'], _count: { _all: true } }),
      prisma.legalRegisterItem.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const counts: Record<string, number> = {};
    for (const r of bySource) counts[r.source] = r._count._all;
    const registerCounts: Record<string, number> = {};
    for (const r of register) registerCounts[r.status] = r._count._all;

    const payload = (lastSync?.payload || {}) as Record<string, unknown>;
    return ok({
      drive: {
        folderId,
        folderUrl: driveFolderUrl(folderId),
        folderName: typeof payload.folderName === 'string' ? payload.folderName : null,
        lastSync: lastSync ? { status: lastSync.status, message: lastSync.message, at: lastSync.createdAt } : null,
      },
      files: { total: bySource.reduce((n, r) => n + r._count._all, 0), drive: counts.DRIVE || 0, uploaded: counts.UPLOAD || 0 },
      register: {
        total: register.reduce((n, r) => n + r._count._all, 0),
        onFile: registerCounts.ON_FILE || 0,
        required: registerCounts.REQUIRED || 0,
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
