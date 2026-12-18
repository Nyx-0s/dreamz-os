import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, hasPermission, type SessionUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { assertSameOrigin } from '@/lib/csrf';

export const dynamic = 'force-dynamic';

const signSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  documentTitle: z.string().trim().min(2).max(200),
  registerItemId: z.string().uuid().optional().nullable(),
  fileId: z.string().uuid().optional().nullable(),
});

export async function GET() {
  try {
    const user = await requireUser() as unknown as SessionUser;
    const isAdmin = hasPermission(user, 'admin.*');
    const where = isAdmin ? {} : { userId: user.id };
    const [signatures, registerItems] = await Promise.all([
      (prisma as any).legalSignature.findMany({
        where,
        orderBy: { signedAt: 'desc' },
        take: 500,
        select: { id: true, userId: true, fullName: true, email: true, documentTitle: true, registerItemId: true, fileId: true, signedAt: true },
      }),
      prisma.legalRegisterItem.findMany({
        orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
        select: { id: true, title: true, category: true, status: true, fileId: true },
      }),
    ]);
    return ok({ signatures, registerItems, canViewAll: isAdmin, myUserId: user.id });
  } catch (e) {
    return handleApiError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireUser() as unknown as SessionUser;
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `legal-sign:${user.id}`), limit: 30, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many requests', 429);

    const body = await req.json().catch(() => ({}));
    const parsed = signSchema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { fullName, documentTitle, registerItemId, fileId } = parsed.data;

    // prevent duplicate signature for same user + same document
    const existing = await (prisma as any).legalSignature.findFirst({
      where: { userId: user.id, documentTitle, registerItemId: registerItemId || null, fileId: fileId || null },
      select: { id: true, signedAt: true },
    });
    if (existing) return bad('You have already signed this document.', 409);

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || null;
    const userAgent = (req.headers.get('user-agent') || '').slice(0, 300) || null;
    const email = (user as any).email || null;

    const sig = await (prisma as any).legalSignature.create({
      data: { userId: user.id, fullName, email, documentTitle, registerItemId: registerItemId || null, fileId: fileId || null, ip, userAgent },
      select: { id: true, fullName: true, documentTitle: true, signedAt: true },
    });

    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'LegalSignature', entityId: sig.id, summary: `Signed legal document: ${documentTitle}`, after: { fullName, documentTitle, registerItemId, fileId } });

    // Notify Super Admin(s)
    const admins = await prisma.user.findMany({ where: { deletedAt: null, status: 'ACTIVE', roles: { some: { role: { name: { in: ['Super Admin','MD','CEO'] } } } } }, select: { id: true } });
    if (admins.length) {
      await (prisma as any).notification.createMany({ data: admins.map((a:any) => ({ userId: a.id, channel: 'IN_APP', title: 'Document signed', body: `${fullName} signed "${documentTitle}"`, status: 'PENDING', meta: { type: 'LEGAL_SIGNATURE', signatureId: sig.id, signerUserId: user.id, documentTitle } })) }).catch(() => null);
    }

    return ok({ ok: true, signature: sig });
  } catch (e) {
    return handleApiError(e);
  }
}
