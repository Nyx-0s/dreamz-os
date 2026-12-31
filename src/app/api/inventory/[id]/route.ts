import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import {
  INVENTORY_CATEGORY_KEYS, INVENTORY_KIND_KEYS, MAX_INVENTORY_QUANTITY, stockState,
} from '@/lib/inventory';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  category: z.enum(INVENTORY_CATEGORY_KEYS as [string, ...string[]]).optional(),
  kind: z.enum(INVENTORY_KIND_KEYS as [string, ...string[]]).optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  minQuantity: z.coerce.number().int().min(0).max(MAX_INVENTORY_QUANTITY).optional(),
  location: z.string().trim().max(80).nullable().optional(),
  serialNumber: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
});

/**
 * Edit an item's details (name, category, unit, minimum level, location, serial, notes, active).
 * The stock count is never changed here — use Stock in / Stock out / Adjust count so every change is logged.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requirePermission('inventory.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (body && typeof body === 'object' && 'quantity' in (body as Record<string, unknown>)) {
      return bad('Use Stock in, Stock out or Adjust count to change the quantity so the change is recorded in the stock log.', 400);
    }
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;

    const before = await prisma.inventoryItem.findUnique({ where: { id } });
    if (!before) return bad('Item not found', 404);

    if (d.name || d.category) {
      const name = d.name ?? before.name;
      const category = d.category ?? before.category;
      const duplicate = await prisma.inventoryItem.findFirst({
        where: { id: { not: id }, name: { equals: name, mode: 'insensitive' }, category, isActive: true },
        select: { id: true, name: true },
      });
      if (duplicate) return bad(`"${duplicate.name}" already exists in this category.`, 409);
    }

    const data: Record<string, unknown> = {};
    if (d.name !== undefined) data.name = d.name;
    if (d.category !== undefined) data.category = d.category;
    if (d.kind !== undefined) data.kind = d.kind;
    if (d.unit !== undefined) data.unit = d.unit;
    if (d.minQuantity !== undefined) data.minQuantity = d.minQuantity;
    if (d.location !== undefined) data.location = d.location || null;
    if (d.serialNumber !== undefined) data.serialNumber = d.serialNumber || null;
    if (d.notes !== undefined) data.notes = d.notes || null;
    if (d.isActive !== undefined) data.isActive = d.isActive;

    const updated = await prisma.inventoryItem.update({ where: { id }, data });

    await auditLog({
      actorId: user.id, action: 'UPDATE', entityType: 'InventoryItem', entityId: updated.id,
      summary: `Updated inventory item "${updated.name}"${d.isActive === false ? ' (archived)' : d.isActive === true && !before.isActive ? ' (restored)' : ''}`,
      before: { name: before.name, category: before.category, kind: before.kind, unit: before.unit, minQuantity: before.minQuantity, location: before.location, serialNumber: before.serialNumber, notes: before.notes, isActive: before.isActive },
      after: data,
    });

    return ok({
      item: {
        id: updated.id, name: updated.name, category: updated.category, kind: updated.kind, unit: updated.unit,
        quantity: updated.quantity, minQuantity: updated.minQuantity, location: updated.location, serialNumber: updated.serialNumber,
        notes: updated.notes, isActive: updated.isActive, createdAt: updated.createdAt, updatedAt: updated.updatedAt,
        state: stockState(updated.quantity, updated.minQuantity),
      },
    });
  } catch (e) { return handleApiError(e); }
}
