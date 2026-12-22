import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isManagerRole, isAdminRole, hasPermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const createSchema = z.object({ name: z.string().trim().min(2).max(60) });

/** Lead sources are a shared lookup list: any signed-in user can read them for the lead form. */
export async function GET() {
  try {
    await requireUser();
    const sources = await prisma.leadSource.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { leads: true } } },
    });
    return ok({ sources: sources.map((s) => ({ id: s.id, name: s.name, leadCount: s._count.leads, createdAt: s.createdAt })) });
  } catch (e) { return handleApiError(e); }
}

/** Adding a lead source is a management/settings action (MD, CEO, Super Admin, managers, or settings.* holders). */
export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !isAdminRole(user) && !hasPermission(user, 'settings.*')) return bad('Only managers or settings admins can add lead sources', 403);
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) return bad('Enter a source name (2–60 characters)', 400, parsed.error.flatten());
    const name = parsed.data.name.replace(/\s+/g, ' ');
    const existing = await prisma.leadSource.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true, name: true } });
    if (existing) return bad(`Lead source "${existing.name}" already exists`, 409);
    const source = await prisma.leadSource.create({ data: { name } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'LeadSource', entityId: source.id, summary: `Added lead source ${name}`, after: source });
    return ok({ source: { id: source.id, name: source.name, leadCount: 0 } }, 201);
  } catch (e) { return handleApiError(e); }
}
