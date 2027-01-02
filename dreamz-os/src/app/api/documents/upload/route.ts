import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { savePrivateFileSmart } from '@/lib/storage';
import { resolveDocumentFolder, fullDocumentPath } from '@/lib/document-folders';

const ALLOWED = new Set(['application/pdf','image/jpeg','image/png','image/webp','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
const MAX_BYTES = 10 * 1024 * 1024; // 10MB

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('documents.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `upload:${user.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const form = await req.formData();
    const file = form.get('file');
    const title = String(form.get('title') || '');
    const sensitivity = String(form.get('sensitivity') || 'NORMAL');
    const caseId = String(form.get('caseId') || '');
    const personId = String(form.get('personId') || '');
    const domain = String(form.get('domain') || '');
    const subDomain = String(form.get('subDomain') || '');
    const folderChoice = resolveDocumentFolder(domain, subDomain);
    if (!folderChoice.ok) return bad('Unknown document folder', 400);
    const folderRel = folderChoice.relative;
    const folderFull = fullDocumentPath(folderRel);
    if (!(file instanceof File)) return bad('File is required', 400);
    if (!title.trim()) return bad('Title is required', 400);
    if (file.size > MAX_BYTES) return bad('File too large (max 10MB)', 400);
    if (file.type && !ALLOWED.has(file.type)) return bad(`Unsupported file type: ${file.type}`, 400);

    // verify linked entities and access
    if (caseId) {
      const c = await prisma.caseRecord.findUnique({ where: { id: caseId } });
      if (!c) return bad('Linked case not found', 404);
      const { assertRecordAccess } = await import('@/lib/rbac');
      assertRecordAccess(user, c.ownerId);
    }
    if (personId) {
      const p = await prisma.person.findUnique({ where: { id: personId } });
      if (!p) return bad('Linked person not found', 404);
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = await savePrivateFileSmart(bytes, file.name || 'upload', folderFull);

    const doc = await prisma.document.create({
      data: {
        title: title.trim(),
        fileName: file.name || 'upload',
        mimeType: file.type || null,
        sizeBytes: file.size,
        storageKey: saved.storageKey,
        folder: folderFull,
        sensitivity: sensitivity === 'SENSITIVE' ? 'SENSITIVE' : 'NORMAL',
        uploadedById: user.id,
        links: {
          create: [
            ...(caseId ? [{ caseId, entityType: 'CaseRecord', entityId: caseId }] : []),
            ...(personId ? [{ personId, entityType: 'Person', entityId: personId }] : []),
          ],
        },
      },
    });
    await prisma.documentAccessLog.create({ data: { documentId: doc.id, userId: user.id, action: 'UPLOAD' } });
    await auditLog({ actorId: user.id, action: 'UPLOAD_DOCUMENT', entityType: 'Document', entityId: doc.id, summary: `Uploaded document ${doc.title}`, after: { fileName: doc.fileName, sensitivity: doc.sensitivity, caseId: caseId || null } });
    return ok({ document: { id: doc.id, title: doc.title, fileName: doc.fileName, sensitivity: doc.sensitivity, folder: doc.folder } }, 201);
  } catch (e) { return handleApiError(e); }
}
