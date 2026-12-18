import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
import { requireUser, isManagerRole, hasPermission } from '@/lib/rbac';

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser();
    if (!isManagerRole(user) && !hasPermission(user, 'settings.*')) return bad('Forbidden', 403);
    const { searchParams } = new URL(req.url);
    const take = Math.min(200, Math.max(1, Number(searchParams.get('take') || 50)));
    const logs = await prisma.auditLog.findMany({ where: { action: { in: ['AUTOMATION_RUN','AUTOMATION_ERROR'] } }, orderBy: { createdAt: 'desc' }, take });
    return ok({ logs });
  } catch (e) { return handleApiError(e); }
}
