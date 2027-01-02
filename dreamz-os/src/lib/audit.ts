import { prisma } from './prisma';

export async function auditLog(params: {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: params.actorId ?? null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId ?? null,
        summary: params.summary,
        before: params.before as any,
        after: params.after as any,
        ip: params.ip ?? null,
      },
    });
  } catch (e) {
    console.error('auditLog failed', e);
  }
}
