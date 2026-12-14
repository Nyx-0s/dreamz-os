import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { readPrivateFile } from '@/lib/storage';

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const user = await requireUser();
    const doc = await prisma.employeeDocument.findUnique({ where: { id: params.id } });
    if (!doc) return bad('Document not found', 404);
    const isHr = hasPermission(user, 'hrms.*');
    if (!isHr) {
      const selfEmp = await prisma.employee.findFirst({ where: { userId: user.id } });
      if (!selfEmp || selfEmp.id !== doc.employeeId) return bad('Forbidden', 403);
    }
    if (!doc.storageKey) return bad('No file stored for this document', 404);
    const file = readPrivateFile(doc.storageKey);
    await auditLog({ actorId: user.id, action: 'DOWNLOAD_EMPLOYEE_DOCUMENT', entityType: 'EmployeeDocument', entityId: doc.id, summary: `Downloaded employee document ${doc.title}` });
    return new Response(new Uint8Array(file.buffer), { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${(doc.fileName || 'document').replace(/"/g,'')}"` } });
  } catch (e) { return handleApiError(e); }
}
