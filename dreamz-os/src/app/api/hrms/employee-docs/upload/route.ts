import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { savePrivateFile } from '@/lib/storage';

const ALLOWED = new Set(['application/pdf','image/png','image/jpeg','image/webp','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `upload:${user.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const { isManagerRole } = await import('@/lib/rbac');
    if (!isManagerRole(user)) return bad('Only HR managers/admins can upload employee documents', 403);
    const form = await req.formData();
    const file = form.get('file');
    const employeeId = String(form.get('employeeId') || '');
    const type = String(form.get('type') || 'OTHER');
    const title = String(form.get('title') || '').trim();
    if (!employeeId || !title) return bad('employeeId and title are required');
    if (!(file instanceof File)) return bad('file is required');
    if (file.size > MAX_BYTES) return bad('File too large (max 10MB)');
    if (file.type && !ALLOWED.has(file.type)) return bad('Unsupported file type');
    const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) return bad('Employee not found', 404);
    const bytes = Buffer.from(await file.arrayBuffer());
    const saved = savePrivateFile(bytes, file.name || 'upload');
    const doc = await prisma.employeeDocument.create({ data: { employeeId, type, title, fileName: file.name || saved.storageKey, storageKey: saved.storageKey, sensitivity: 'SENSITIVE' } });
    await auditLog({ actorId: user.id, action: 'UPLOAD_EMPLOYEE_DOCUMENT', entityType: 'EmployeeDocument', entityId: doc.id, summary: `Uploaded employee document ${title}`, after: { employeeId, type, title, fileName: doc.fileName } });
    return ok({ document: doc }, 201);
  } catch (e) { return handleApiError(e); }
}
