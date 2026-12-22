import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { assertSameOrigin } from '@/lib/csrf';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { EXPIRY_DATE_RE, parseExpiryDate } from '@/lib/legal-vault';

// Legal & compliance vault: the company legal-document register (PoA, registrations, policies...).
// Admin-only (Super Admin / MD / CEO by default; a Super Admin may grant `admin.*` to others).

const createSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z.string().trim().max(60).optional(),
  expiryDate: z.string().regex(EXPIRY_DATE_RE).nullable().optional(),
  notes: z.string().trim().max(600).nullable().optional(),
});

export async function GET() {
  try {
    await requirePermission('admin.*');
    const items = await prisma.legalRegisterItem.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: { file: { select: { id: true, title: true, fileName: true, mimeType: true, sizeBytes: true, source: true } } },
    });
    return ok({ items });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('admin.*');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `legal-register:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) return bad('Title is required (2–160 characters); dates use YYYY-MM-DD', 400);

    const last = await prisma.legalRegisterItem.findFirst({ orderBy: { sortOrder: 'desc' }, select: { sortOrder: true } });
    const item = await prisma.legalRegisterItem.create({
      data: {
        title: parsed.data.title,
        category: parsed.data.category || 'Other',
        expiryDate: parseExpiryDate(parsed.data.expiryDate) ?? null,
        notes: parsed.data.notes || null,
        sortOrder: (last?.sortOrder ?? 100) + 10,
        updatedById: user.id,
      },
      include: { file: { select: { id: true, title: true, fileName: true, mimeType: true, sizeBytes: true, source: true } } },
    });
    await auditLog({
      actorId: user.id,
      action: 'CREATE_LEGAL_REGISTER_ITEM',
      entityType: 'LegalRegisterItem',
      entityId: item.id,
      summary: `Added "${item.title}" to the legal register`,
      after: { title: item.title, category: item.category },
    });
    return ok({ item }, 201);
  } catch (e) {
    return handleApiError(e);
  }
}
