import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { assertSameOrigin } from '@/lib/csrf';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { savePrivateFileSmart } from '@/lib/storage';

// Upload a legal document straight into the private vault (optionally attaching it to a
// register entry). Stored through the same private storage as other CRM documents.

const ALLOWED = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('admin.*');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `legal-upload:${user.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const form = await req.formData();
    const file = form.get('file');
    const title = String(form.get('title') || '').trim();
    const registerItemId = String(form.get('registerItemId') || '').trim();

    if (!(file instanceof File)) return bad('File is required', 400);
    if (file.size === 0) return bad('The file is empty', 400);
    if (file.size > MAX_BYTES) return bad('File too large (max 20MB)', 400);
    if (file.type && !ALLOWED.has(file.type)) return bad(`Unsupported file type: ${file.type}. Use PDF, JPG, PNG, WEBP, TXT, DOCX or XLSX.`, 400);

    let item: { id: string; title: string; status: string; fileId: string | null } | null = null;
    if (registerItemId) {
      item = await prisma.legalRegisterItem.findUnique({ where: { id: registerItemId }, select: { id: true, title: true, status: true, fileId: true } });
      if (!item) return bad('Register entry not found', 404);
    }

    const originalName = file.name || 'document';
    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = await savePrivateFileSmart(bytes, originalName);

    const created = await prisma.$transaction(async (tx) => {
      const f = await tx.legalFile.create({
        data: {
          title: title || originalName,
          fileName: originalName,
          mimeType: file.type || null,
          sizeBytes: file.size,
          storageKey: saved.storageKey,
          source: 'UPLOAD',
          uploadedById: user.id,
        },
      });
      await tx.legalFileAccessLog.create({ data: { fileId: f.id, userId: user.id, action: 'UPLOAD' } });
      if (item) {
        // A fresh upload attached to an entry replaces whatever file it had before.
        await tx.legalRegisterItem.update({
          where: { id: item.id },
          data: { fileId: f.id, updatedById: user.id, ...(item.status === 'REQUIRED' ? { status: 'ON_FILE' } : {}) },
        });
      }
      return f;
    });

    await auditLog({
      actorId: user.id,
      action: 'UPLOAD_LEGAL_FILE',
      entityType: 'LegalFile',
      entityId: created.id,
      summary: `Uploaded legal document "${created.title}"${item ? ` for "${item.title}"` : ''}`,
      after: { fileName: created.fileName, sizeBytes: created.sizeBytes, registerItemId: item?.id ?? null },
    });

    return ok({ file: { id: created.id, title: created.title, fileName: created.fileName, sizeBytes: created.sizeBytes } }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}
