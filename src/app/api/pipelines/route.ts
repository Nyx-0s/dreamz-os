import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const stageSchema = z.object({ name: z.string().min(1), order: z.number().int(), isTerminal: z.boolean().optional(), isWon: z.boolean().optional(), isLost: z.boolean().optional() });
const createSchema = z.object({ name: z.string().min(1), vertical: z.string().min(1), description: z.string().optional(), stages: z.array(stageSchema).min(1) });

export async function GET() {
  try {
    await requirePermission('pipelines.*');
    const pipelines = await prisma.pipeline.findMany({ include: { stages: { orderBy: { order: 'asc' } }, _count: { select: { cases: true } } }, orderBy: [{ vertical: 'asc' }, { name: 'asc' }] });
    return ok({ pipelines });
  } catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('pipelines.*');
    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const p = await prisma.pipeline.create({
      data: {
        name: parsed.data.name,
        vertical: parsed.data.vertical,
        description: parsed.data.description,
        stages: { create: parsed.data.stages.map(s => ({ name: s.name, order: s.order, isTerminal: !!s.isTerminal, isWon: !!s.isWon, isLost: !!s.isLost })) },
      },
      include: { stages: true },
    });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Pipeline', entityId: p.id, summary: `Created pipeline ${p.name}`, after: p });
    return ok({ pipeline: p }, 201);
  } catch (e) { return handleApiError(e); }
}
