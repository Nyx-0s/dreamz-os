import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';

export const dynamic = 'force-dynamic';

const TOKEN = 'cffd2f5b6293171a68b1bda85d7b122babc7f987ffc16fca';

export async function POST(req: NextRequest) {
  try {
    const token = req.headers.get('x-reset-token') || '';
    if (token !== TOKEN) return bad('Forbidden', 403);

    const email = 'aryan.ahlawat@dreamz.local'.toLowerCase();
    const passwordHash = await bcrypt.hash('Passw0rd@Admin7', 12);
    const roleNames = ['Super Admin', 'HR Manager', 'Finance Manager'];
    const roles = await prisma.role.findMany({ where: { name: { in: roleNames } }, select: { id: true, name: true } });
    const missing = roleNames.filter((n) => !roles.some((r) => r.name === n));
    if (missing.length) return bad('Missing roles: ' + missing.join(', ') + '. Run roles:sync first.', 400);

    const user = await prisma.user.upsert({
      where: { email },
      update: { name: 'Aryan Ahlawat', passwordHash, status: 'ACTIVE', mustChangePassword: false, passwordChangedAt: new Date(), deletedAt: null },
      create: { email, name: 'Aryan Ahlawat', passwordHash, status: 'ACTIVE', mustChangePassword: false, passwordChangedAt: new Date() },
      select: { id: true, email: true },
    });

    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.createMany({ data: roles.map((r) => ({ userId: user.id, roleId: r.id })) });

    return ok({ ok: true, id: user.id, email: user.email, roles: roles.map((r) => r.name) });
  } catch (e) {
    return handleApiError(e);
  }
}
