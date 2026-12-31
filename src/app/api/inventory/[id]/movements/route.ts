import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { MAX_INVENTORY_QUANTITY, stockState } from '@/lib/inventory';

export const dynamic = 'force-dynamic';

const schema = z.object({
  type: z.enum(['IN', 'OUT', 'ADJUST']),
  // IN / OUT: units received or issued (1 or more). ADJUST: the counted quantity on the shelf (0 or more).
  quantity: z.coerce.number().int().min(0).max(MAX_INVENTORY_QUANTITY),
  issuedToId: z.string().min(1).nullable().optional(),
  issuedToName: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
});

/** Stock log for one item (newest first). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission('inventory.*');
    const { id } = await params;
    const item = await prisma.inventoryItem.findUnique({ where: { id }, select: { id: true, name: true, unit: true, quantity: true, minQuantity: true, isActive: true } });
    if (!item) return bad('Item not found', 404);
    const movements = await prisma.inventoryMovement.findMany({
      where: { itemId: id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        issuedTo: { select: { id: true, firstName: true, lastName: true, designation: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });
    return ok({
      item: { ...item, state: stockState(item.quantity, item.minQuantity) },
      movements: movements.map((m) => ({
        id: m.id, type: m.type, quantity: m.quantity, balanceAfter: m.balanceAfter,
        issuedTo: m.issuedTo ? { id: m.issuedTo.id, name: [m.issuedTo.firstName, m.issuedTo.lastName].filter(Boolean).join(' '), designation: m.issuedTo.designation } : null,
        issuedToName: m.issuedToName, note: m.note, createdBy: m.createdBy, createdAt: m.createdAt,
      })),
    });
  } catch (e) { return handleApiError(e); }
}

/** Stock in (received), stock out (issued / used) or a physical count adjustment. Every change is logged. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requirePermission('inventory.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `inventory-move:${user.id}`), limit: 120, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const { id } = await params;
    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;
    if ((d.type === 'IN' || d.type === 'OUT') && d.quantity < 1) return bad('Enter how many units (1 or more).', 400);

    // Who received it: a linked employee (dropdown) or a free-text name (visitor, office use …).
    let issuedToId: string | null = null;
    let issuedToName: string | null = (d.issuedToName || '').trim() || null;
    if (d.issuedToId) {
      const emp = await prisma.employee.findFirst({ where: { id: d.issuedToId, deletedAt: null }, select: { id: true, firstName: true, lastName: true } });
      if (!emp) return bad('The person it is issued to was not found.', 400);
      issuedToId = emp.id;
      issuedToName = [emp.firstName, emp.lastName].filter(Boolean).join(' ') || issuedToName;
    }
    if (d.type === 'OUT' && !issuedToId && !issuedToName) {
      return bad('Say who is taking it (an employee or a name such as "Office use").', 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({ where: { id } });
      if (!item) return { error: 'notfound' as const };
      if (!item.isActive) return { error: 'inactive' as const };

      if (d.type === 'IN') {
        const updated = await tx.inventoryItem.update({ where: { id }, data: { quantity: { increment: d.quantity } } });
        const movement = await tx.inventoryMovement.create({
          data: { itemId: id, type: 'IN', quantity: d.quantity, balanceAfter: updated.quantity, issuedToName, note: d.note || null, createdById: user.id },
        });
        return { item: updated, movement, beforeQty: item.quantity };
      }

      if (d.type === 'OUT') {
        // Conditional decrement: the stock can never go below zero, even with two people saving at once.
        const res = await tx.inventoryItem.updateMany({
          where: { id, isActive: true, quantity: { gte: d.quantity } },
          data: { quantity: { decrement: d.quantity } },
        });
        if (res.count === 0) return { error: 'short' as const, available: item.quantity };
        const updated = await tx.inventoryItem.findUniqueOrThrow({ where: { id } });
        const movement = await tx.inventoryMovement.create({
          data: { itemId: id, type: 'OUT', quantity: d.quantity, balanceAfter: updated.quantity, issuedToId, issuedToName, note: d.note || null, createdById: user.id },
        });
        return { item: updated, movement, beforeQty: item.quantity };
      }

      // ADJUST: the counted quantity on the shelf becomes the new stock level.
      const diff = d.quantity - item.quantity;
      if (diff === 0) return { item, movement: null, unchanged: true as const, beforeQty: item.quantity };
      const updated = await tx.inventoryItem.update({ where: { id }, data: { quantity: d.quantity } });
      const movement = await tx.inventoryMovement.create({
        data: {
          itemId: id, type: 'ADJUST', quantity: Math.abs(diff), balanceAfter: d.quantity,
          note: d.note || `Physical count: ${item.quantity} → ${d.quantity}`, createdById: user.id,
        },
      });
      return { item: updated, movement, beforeQty: item.quantity };
    });

    if ('error' in result) {
      if (result.error === 'notfound') return bad('Item not found', 404);
      if (result.error === 'inactive') return bad('This item is archived. Restore it before changing stock.', 400);
      return bad(`Not enough stock — only ${result.available} left.`, 400);
    }

    const item = result.item;
    const serialized = {
      id: item.id, name: item.name, category: item.category, kind: item.kind, unit: item.unit,
      quantity: item.quantity, minQuantity: item.minQuantity, location: item.location, serialNumber: item.serialNumber,
      notes: item.notes, isActive: item.isActive, updatedAt: item.updatedAt,
      state: stockState(item.quantity, item.minQuantity),
    };

    if (result.movement) {
      const mv = result.movement;
      const label = d.type === 'IN' ? 'Stock in' : d.type === 'OUT' ? 'Stock out' : 'Count adjusted';
      const who = d.type === 'OUT' && issuedToName ? ` → ${issuedToName}` : '';
      await auditLog({
        actorId: user.id, action: d.type === 'IN' ? 'CREATE' : 'UPDATE', entityType: 'InventoryItem', entityId: item.id,
        summary: `${label}: ${mv.quantity} ${item.unit} of "${item.name}"${who} — ${item.quantity} ${item.unit} left`,
        before: { quantity: result.beforeQty },
        after: { type: mv.type, quantity: mv.quantity, balanceAfter: mv.balanceAfter, issuedTo: issuedToName, note: mv.note },
      });
    }

    return ok({
      item: serialized,
      movement: result.movement ? {
        id: result.movement.id, type: result.movement.type, quantity: result.movement.quantity, balanceAfter: result.movement.balanceAfter,
        note: result.movement.note, createdAt: result.movement.createdAt, issuedToName: result.movement.issuedToName,
      } : null,
      unchanged: 'unchanged' in result ? true : false,
    });
  } catch (e) { return handleApiError(e); }
}
