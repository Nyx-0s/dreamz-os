import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

// Every file kept in the legal vault: copies mirrored from the owner's Google Drive folder
// plus anything uploaded straight into the CRM. Contents are never public - they are only
// served through /api/legal/files/[id]/download to admins, and each download is logged.

export async function GET() {
  try {
    await requirePermission('admin.*');
    const files = await prisma.legalFile.findMany({
      orderBy: [{ folderPath: 'asc' }, { title: 'asc' }],
      take: 1000,
      select: {
        id: true,
        title: true,
        fileName: true,
        folderPath: true,
        mimeType: true,
        sizeBytes: true,
        source: true,
        driveFileId: true,
        driveModifiedAt: true,
        createdAt: true,
        updatedAt: true,
        registerItem: { select: { id: true, title: true } },
        _count: { select: { accessLogs: true } },
      },
    });
    return ok({ files });
  } catch (e) {
    return handleApiError(e);
  }
}
