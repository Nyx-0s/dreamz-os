import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { readPrivateFileSmart } from '@/lib/storage';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requirePermission('documents.*');
    const doc = await prisma.document.findUnique({ where: { id: id }, include: { links: true } });
    if (!doc || doc.deletedAt) return bad('Document not found', 404);

    const { isManagerRole, assertRecordAccess } = await import('@/lib/rbac');
    const manager = isManagerRole(user);
    const isUploader = doc.uploadedById === user.id;

    // sensitive docs require manager/admin or explicit document permission
    if (doc.sensitivity === 'SENSITIVE') {
      const allowed = manager || user.permissions.includes('documents.sensitive') || isUploader;
      if (!allowed) return bad('Forbidden - sensitive document', 403);
    }

    // access control: manager/uploader ok; otherwise require linked-case ownership access
    if (!manager && !isUploader) {
      const caseLinks = (doc.links || []).filter((l:any) => l.caseId);
      if (caseLinks.length === 0) return bad('Forbidden', 403);
      for (const link of caseLinks) {
        const c = await prisma.caseRecord.findUnique({ where: { id: link.caseId! } });
        if (!c) return bad('Forbidden', 403);
        assertRecordAccess(user, c.ownerId); // throws 403 if not owner/manager
      }
    } else if (!manager) {
      // uploader non-manager: still enforce case access if linked to a case
      const caseLinks = (doc.links || []).filter((l:any) => l.caseId);
      for (const link of caseLinks) {
        const c = await prisma.caseRecord.findUnique({ where: { id: link.caseId! } });
        if (c) assertRecordAccess(user, c.ownerId);
      }
    }

    const file = await readPrivateFileSmart(doc.storageKey);
    await prisma.documentAccessLog.create({ data: { documentId: doc.id, userId: user.id, action: 'DOWNLOAD' } });
    await auditLog({ actorId: user.id, action: 'DOWNLOAD_DOCUMENT', entityType: 'Document', entityId: doc.id, summary: `Downloaded document ${doc.title}` });

    return new NextResponse(file.buffer, {
      status: 200,
      headers: {
        'Content-Type': doc.mimeType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${doc.fileName.replace(/"/g, '')}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) { return handleApiError(e); }
}
