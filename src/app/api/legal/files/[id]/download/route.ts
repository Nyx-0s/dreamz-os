import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { readPrivateFileSmart } from '@/lib/storage';

// Download a legal-vault file. Admin-only, never cached by shared caches, and every download
// is written to the file's access log and the global audit trail.

function contentDisposition(name: string) {
  const ascii = String(name || 'document').replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '').slice(0, 150) || 'document';
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name || 'document')}`;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('admin.*');
    const file = await prisma.legalFile.findUnique({ where: { id: id }, select: { id: true, title: true, fileName: true, mimeType: true, storageKey: true } });
    if (!file) return bad('File not found', 404);

    let content: { buffer: Buffer };
    try {
      content = await readPrivateFileSmart(file.storageKey);
    } catch {
      return bad('The stored copy of this file is missing (a redeploy may have cleared it). Run "Sync from Drive" again, or upload the file once more.', 404);
    }

    await prisma.legalFileAccessLog.create({ data: { fileId: file.id, userId: user.id, action: 'DOWNLOAD' } });
    await auditLog({
      actorId: user.id,
      action: 'DOWNLOAD_LEGAL_FILE',
      entityType: 'LegalFile',
      entityId: file.id,
      summary: `Downloaded legal document "${file.title}"`,
      after: { fileName: file.fileName },
    });

    return new NextResponse(content.buffer as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': file.mimeType || 'application/octet-stream',
        'Content-Disposition': contentDisposition(file.fileName || file.title),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
