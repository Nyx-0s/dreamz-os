import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import {
  INVENTORY_CATEGORIES, INVENTORY_CATEGORY_KEYS, INVENTORY_KINDS, INVENTORY_KIND_KEYS,
  MAX_INVENTORY_QUANTITY, stockState,
} from '@/lib/inventory';

export const dynamic = 'force-dynamic';

const createSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.enum(INVENTORY_CATEGORY_KEYS as [string, ...string[]]),
  kind: z.enum(INVENTORY_KIND_KEYS as [string, ...string[]]).optional().default('CONSUMABLE'),
  unit: z.string().trim().max(20).optional().default('pcs'),
  // Opening stock count (0 = create the item empty and add stock later with a Stock in).
  quantity: z.coerce.number().int().min(0).max(MAX_INVENTORY_QUANTITY).optional().default(0),
  minQuantity: z.coerce.number().int().min(0).max(MAX_INVENTORY_QUANTITY).optional().default(0),
  location: z.string().trim().max(80).optional(),
  serialNumber: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
});

/** List inventory items (optionally filtered) with a summary for the header cards. */
export async function GET(req: NextRequest) {
  try {
    await requirePermission('inventory.*');
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim();
    const category = (searchParams.get('category') || '').trim().toUpperCase();
    const lowOnly = searchParams.get('low') === '1';
    const includeInactive = searchParams.get('includeInactive') === '1';

    const where: Record<string, unknown> = {};
    if (!includeInactive) where.isActive = true;
    if (category && INVENTORY_CATEGORY_KEYS.includes(category)) where.category = category;
    if (q) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { serialNumber: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
        { notes: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [items, activeAll, employees] = await Promise.all([
      prisma.inventoryItem.findMany({
        where,
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
        take: 1000,
        include: { createdBy: { select: { id: true, name: true } } },
      }),
      // Summary always covers active stock, regardless of the filters above.
      prisma.inventoryItem.findMany({
        where: { isActive: true },
        select: { category: true, quantity: true, minQuantity: true, kind: true },
      }),
      // Active staff for the "issued to" picker (name only, no secrets).
      prisma.employee.findMany({
        where: { deletedAt: null, status: 'ACTIVE' },
        select: { id: true, firstName: true, lastName: true, designation: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
        take: 500,
      }),
    ]);

    const list = lowOnly
      ? items.filter((i) => stockState(i.quantity, i.minQuantity) !== 'OK')
      : items;

    const summary = {
      totalItems: activeAll.length,
      lowStock: activeAll.filter((i) => stockState(i.quantity, i.minQuantity) === 'LOW').length,
      outOfStock: activeAll.filter((i) => i.quantity <= 0).length,
      assets: activeAll.filter((i) => i.kind === 'ASSET').length,
      byCategory: INVENTORY_CATEGORIES.map((c) => ({
        key: c.key,
        label: c.label,
        items: activeAll.filter((i) => i.category === c.key).length,
      })),
    };

    return ok({
      items: list.map((i) => ({
        id: i.id, name: i.name, category: i.category, kind: i.kind, unit: i.unit,
        quantity: i.quantity, minQuantity: i.minQuantity, location: i.location, serialNumber: i.serialNumber,
        notes: i.notes, isActive: i.isActive, createdBy: i.createdBy, createdAt: i.createdAt, updatedAt: i.updatedAt,
        state: stockState(i.quantity, i.minQuantity),
      })),
      summary,
      categories: INVENTORY_CATEGORIES,
      kinds: INVENTORY_KINDS,
      employees: employees.map((e) => ({ id: e.id, name: [e.firstName, e.lastName].filter(Boolean).join(' '), designation: e.designation || null })),
    });
  } catch (e) { return handleApiError(e); }
}

/** Add an inventory item. An opening count above zero is logged as the first Stock in movement. */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('inventory.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `inventory-create:${user.id}`), limit: 60, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;

    const duplicate = await prisma.inventoryItem.findFirst({
      where: { name: { equals: d.name, mode: 'insensitive' }, category: d.category, isActive: true },
      select: { id: true, name: true },
    });
    if (duplicate) return bad(`"${duplicate.name}" is already in this category — add stock to the existing item instead.`, 409);

    const created = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.create({
        data: {
          name: d.name, category: d.category, kind: d.kind, unit: d.unit || 'pcs',
          quantity: d.quantity, minQuantity: d.minQuantity,
          location: d.location || null, serialNumber: d.serialNumber || null, notes: d.notes || null,
          createdById: user.id,
        },
      });
      if (d.quantity > 0) {
        await tx.inventoryMovement.create({
          data: { itemId: item.id, type: 'IN', quantity: d.quantity, balanceAfter: d.quantity, note: 'Opening stock', createdById: user.id },
        });
      }
      return item;
    });

    await auditLog({
      actorId: user.id, action: 'CREATE', entityType: 'InventoryItem', entityId: created.id,
      summary: `Added inventory item "${created.name}" (${created.category}) with opening stock ${created.quantity} ${created.unit}`,
      after: { name: created.name, category: created.category, kind: created.kind, unit: created.unit, quantity: created.quantity, minQuantity: created.minQuantity, location: created.location, serialNumber: created.serialNumber },
    });

    return ok({
      item: {
        id: created.id, name: created.name, category: created.category, kind: created.kind, unit: created.unit,
        quantity: created.quantity, minQuantity: created.minQuantity, location: created.location, serialNumber: created.serialNumber,
        notes: created.notes, isActive: created.isActive, createdAt: created.createdAt, updatedAt: created.updatedAt,
        state: stockState(created.quantity, created.minQuantity),
      },
    });
  } catch (e) { return handleApiError(e); }
}
