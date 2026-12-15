import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { readPrivateFileSmart } from '@/lib/storage';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requirePermission('documents.*');
    const doc = await prisma.document.findUnique({ where: { id: params.id }, include: { links: true } });
    if (!doc || doc.deletedAt) return bad('Document not found', 404);

    // sensitive docs require manager/admin or explicit document permission (basic policy)
    if (doc.sensitivity === 'SENSITIVE') {
      const allowed = user.roles.some(r => ['Super Admin','MD','Operations Manager','HR Manager','Department Head','Finance'].includes(r)) || user.permissions.includes('documents.sensitive');
      if (!allowed) return bad('Forbidden - sensitive document', 403);
    }

    // if linked to cases, enforce case ownership/access
    const caseLinks = (doc.links || []).filter((l:any) => l.caseId);
    if (caseLinks.length > 0) {
      const { assertRecordAccess } = await import('@/lib/rbac');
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
