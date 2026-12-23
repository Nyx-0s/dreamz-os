import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, isAdminRole, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const renameSchema = z.object({ name: z.string().trim().min(2).max(60) });

function canManage(user: Awaited<ReturnType<typeof requireUser>>) {
  return isManagerRole(user) || isAdminRole(user) || hasPermission(user, 'settings.*');
}

/** Rename a lead source. Leads attached to it keep their link (the source id does not change). */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requireUser();
    if (!canManage(user)) return bad('Only managers or settings admins can edit lead sources', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const parsed = renameSchema.safeParse(await req.json());
    if (!parsed.success) return bad('Enter a source name (2–60 characters)', 400, parsed.error.flatten());
    const name = parsed.data.name.replace(/\s+/g, ' ');
    const before = await prisma.leadSource.findUnique({ where: { id: id } });
    if (!before) return bad('Lead source not found', 404);
    const clash = await prisma.leadSource.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, id: { not: id } }, select: { name: true } });
    if (clash) return bad(`Lead source "${clash.name}" already exists`, 409);
    const source = await prisma.leadSource.update({ where: { id: id }, data: { name } });
    await auditLog({ actorId: user.id, action: 'UPDATE', entityType: 'LeadSource', entityId: source.id, summary: `Renamed lead source ${before.name} → ${name}`, before, after: source });
    const leadCount = await prisma.lead.count({ where: { sourceId: source.id } });
    return ok({ source: { id: source.id, name: source.name, leadCount } });
  } catch (e) { return handleApiError(e); }
}

/** Delete a lead source that has no leads attached; sources still in use are refused so lead history is not lost. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
  const { id } = await params;
    const user = await requireUser();
    if (!canManage(user)) return bad('Only managers or settings admins can delete lead sources', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const before = await prisma.leadSource.findUnique({ where: { id: id } });
    if (!before) return bad('Lead source not found', 404);
    const leadCount = await prisma.lead.count({ where: { sourceId: id } });
    if (leadCount > 0) return bad(`"${before.name}" is still used by ${leadCount} lead(s). Rename it instead, or move those leads to another source first.`, 409);
    await prisma.leadSource.delete({ where: { id: id } });
    await auditLog({ actorId: user.id, action: 'DELETE', entityType: 'LeadSource', entityId: id, summary: `Deleted lead source ${before.name}`, before });
    return ok({ deleted: true });
  } catch (e) { return handleApiError(e); }
}
