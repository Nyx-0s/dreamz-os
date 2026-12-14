import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({ firstName: z.string().min(1), lastName: z.string().optional(), email: z.string().optional(), phone: z.string().optional() });

export async function GET() {
  try {
    await requirePermission('crm.*');
    const people = await prisma.person.findMany({ where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 200 });
    return ok({ people });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const person = await prisma.person.create({ data: { ...parsed.data } });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Person', entityId: person.id, summary: `Created person ${person.firstName}` });
    return ok({ person }, 201);
  } catch (e) { return handleApiError(e); }
}
