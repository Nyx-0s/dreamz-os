import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { assertSameOrigin } from '@/lib/csrf';
import { auditLog } from '@/lib/audit';

// Remove a file from the legal vault. A register entry that used it goes back to "needed".
// For Drive-mirrored files this only removes the CRM copy; the file in Google Drive is untouched.

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('admin.*');
    assertSameOrigin(req);
    const file = await prisma.legalFile.findUnique({
      where: { id: id },
      select: { id: true, title: true, fileName: true, storageKey: true, source: true, registerItem: { select: { id: true, title: true, status: true } } },
    });
    if (!file) return bad('File not found', 404);

    await prisma.$transaction(async (tx) => {
      if (file.registerItem && file.registerItem.status === 'ON_FILE') {
        await tx.legalRegisterItem.update({ where: { id: file.registerItem.id }, data: { status: 'REQUIRED', updatedById: user.id } });
      }
      // registerItem.fileId is cleared automatically (ON DELETE SET NULL); access logs cascade.
      await tx.legalFile.delete({ where: { id: file.id } });
    });

    // Best-effort cleanup of the private copy on local disk (never touches gdrive: keys or shared keys).
    if (!file.storageKey.startsWith('gdrive:')) {
      try {
        const stillUsed = await prisma.legalFile.count({ where: { storageKey: file.storageKey } });
        if (stillUsed === 0) {
          const root = path.join(process.cwd(), process.env.LOCAL_STORAGE_PATH || '.data/uploads');
          fs.unlinkSync(path.join(root, path.basename(file.storageKey)));
        }
      } catch {
        /* file already gone or storage read-only: nothing else to do */
      }
    }

    await auditLog({
      actorId: user.id,
      action: 'DELETE_LEGAL_FILE',
      entityType: 'LegalFile',
      entityId: file.id,
      summary: `Removed legal document "${file.title}" from the vault`,
      before: { fileName: file.fileName, source: file.source, registerItem: file.registerItem?.title ?? null },
    });
    return ok({ deleted: true });
  } catch (e) {
    return handleApiError(e);
  }
}
