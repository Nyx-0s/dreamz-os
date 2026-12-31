import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

/** Recent stock movements across all items (newest first) — the inventory activity log. */
export async function GET(req: NextRequest) {
  try {
    await requirePermission('inventory.*');
    const { searchParams } = new URL(req.url);
    const itemId = (searchParams.get('itemId') || '').trim() || undefined;
    const type = (searchParams.get('type') || '').trim().toUpperCase();
    const limit = Math.min(200, Math.max(1, Number(searchParams.get('limit') || 50) || 50));

    const where: Record<string, unknown> = {};
    if (itemId) where.itemId = itemId;
    if (type === 'IN' || type === 'OUT' || type === 'ADJUST') where.type = type;

    const movements = await prisma.inventoryMovement.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        item: { select: { id: true, name: true, unit: true, category: true } },
        issuedTo: { select: { id: true, firstName: true, lastName: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return ok({
      movements: movements.map((m) => ({
        id: m.id, type: m.type, quantity: m.quantity, balanceAfter: m.balanceAfter,
        item: m.item, note: m.note,
        issuedTo: m.issuedTo ? { id: m.issuedTo.id, name: [m.issuedTo.firstName, m.issuedTo.lastName].filter(Boolean).join(' ') } : null,
        issuedToName: m.issuedToName,
        createdBy: m.createdBy, createdAt: m.createdAt,
      })),
    });
  } catch (e) { return handleApiError(e); }
}
