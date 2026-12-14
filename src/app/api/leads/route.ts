import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, ownedWhere } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const createSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().min(5),
  vertical: z.string().min(1),
  interestedService: z.string().optional(),
  sourceName: z.string().optional(),
  notes: z.string().optional(),
  ownerId: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const { searchParams } = new URL(req.url);
    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get('limit') || 100)));
    const status = searchParams.get('status') || undefined;
    const vertical = searchParams.get('vertical') || undefined;
    const q = searchParams.get('q') || undefined;
    const scope = ownedWhere(user) as any;
    const and: any[] = [{ deletedAt: null }, scope];
    if (status) and.push({ status });
    if (vertical) and.push({ vertical });
    if (q) and.push({ OR: [{ person: { firstName: { contains: q, mode: 'insensitive' } } }, { person: { lastName: { contains: q, mode: 'insensitive' } } }, { person: { phone: { contains: q, mode: 'insensitive' } } }, { person: { email: { contains: q, mode: 'insensitive' } } }, { interestedService: { contains: q, mode: 'insensitive' } }] });
    const where: any = { AND: and };
    const [leads, total] = await Promise.all([
      prisma.lead.findMany({ where, include: { person: true, owner: true, source: true }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      prisma.lead.count({ where }),
    ]);
    return ok({ leads, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const data = parsed.data;

    // simple dedupe by phone or email
    let person = await prisma.person.findFirst({
      where: { deletedAt: null, OR: [ { phone: data.phone }, ...(data.email ? [{ email: data.email }] : []) ] },
    });
    if (!person) {
      person = await prisma.person.create({ data: { firstName: data.firstName, lastName: data.lastName, email: data.email || null, phone: data.phone } });
    }

    let sourceId: string | undefined;
    if (data.sourceName) {
      const src = await prisma.leadSource.upsert({ where: { name: data.sourceName }, update: {}, create: { name: data.sourceName } });
      sourceId = src.id;
    }

    const lead = await prisma.lead.create({
      data: {
        personId: person.id,
        sourceId,
        ownerId: data.ownerId || user.id,
        vertical: data.vertical,
        status: 'NEW',
        interestedService: data.interestedService,
        notes: data.notes,
      },
      include: { person: true, owner: true, source: true },
    });

    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Lead', entityId: lead.id, summary: `Created lead ${person.firstName} ${person.lastName || ''}`, after: { leadId: lead.id, vertical: lead.vertical } });
    return ok({ lead }, 201);
  } catch (e) { return handleApiError(e); }
}
