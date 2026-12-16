import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole, assertRecordAccess } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';

const schema = z.object({
  leadIds: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(['assign', 'status']),
  ownerId: z.string().optional().nullable(),
  status: z.enum(['NEW','CONTACTED','QUALIFIED','CONVERTED','LOST','ARCHIVED']).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `bulk-leads:${user.id}`), limit: 20, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { leadIds, action, ownerId, status } = parsed.data;

    if (action === 'assign') {
      if (!isManagerRole(user)) return bad('Only managers can bulk assign leads', 403);
      if (!ownerId) return bad('ownerId required', 400);
      const target = await prisma.user.findFirst({ where: { id: ownerId, deletedAt: null, status: 'ACTIVE' }, select: { id: true } });
      if (!target) return bad('Target user not found', 404);
    }
    if (action === 'status' && !status) return bad('status required', 400);

    const results: any[] = [];
    for (const id of leadIds) {
      try {
        const before = await prisma.lead.findUnique({ where: { id } });
        if (!before || before.deletedAt) { results.push({ id, ok: false, error: 'Not found' }); continue; }
        assertRecordAccess(user, before.ownerId);
        if (action === 'assign' && !isManagerRole(user)) { results.push({ id, ok: false, error: 'Forbidden' }); continue; }
        const data: any = {};
        if (action === 'assign') data.ownerId = ownerId;
        if (action === 'status') {
          data.status = status;
          if (status === 'CONVERTED' && !before.convertedAt) data.convertedAt = new Date();
        }
        const updated = await prisma.lead.update({ where: { id }, data });
        await auditLog({ actorId: user.id, action: 'BULK_UPDATE', entityType: 'Lead', entityId: id, summary: `Bulk ${action} lead ${id}`, before: { ownerId: before.ownerId, status: before.status }, after: data });
        results.push({ id, ok: true, status: updated.status, ownerId: updated.ownerId });
      } catch (e: any) {
        results.push({ id, ok: false, error: e?.message === 'FORBIDDEN' ? 'Forbidden' : 'Failed' });
      }
    }
    return ok({ ok: true, action, results, success: results.filter(r=>r.ok).length, failed: results.filter(r=>!r.ok).length });
  } catch (e) { return handleApiError(e); }
}
