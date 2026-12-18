import { prisma } from '@/lib/prisma';
import { ok, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    await requirePermission('crm.*');
    const people = await prisma.person.findMany({ where: { deletedAt: null }, select: { id: true, firstName: true, lastName: true, email: true, phone: true, createdAt: true, _count: { select: { leads: true, cases: true } } }, orderBy: { createdAt: 'desc' }, take: 1000 });
    const groups = new Map<string, typeof people>();
    for (const p of people) {
      const keys = [p.phone?.trim().toLowerCase(), p.email?.trim().toLowerCase()].filter(Boolean) as string[];
      for (const k of keys) {
        const arr = groups.get(k) || [];
        arr.push(p);
        groups.set(k, arr);
      }
    }
    const seen = new Set<string>();
    const duplicates = Array.from(groups.entries())
      .filter(([, arr]) => arr.length > 1)
      .map(([key, arr]) => {
        const uniq = Array.from(new Map(arr.map(x => [x.id, x])).values());
        return { key, count: uniq.length, people: uniq };
      })
      .filter(g => g.count > 1 && !seen.has(g.people.map(p=>p.id).sort().join('|')) && (seen.add(g.people.map(p=>p.id).sort().join('|')) || true));
    return ok({ duplicates });
  } catch (e) { return handleApiError(e); }
}
