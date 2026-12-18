import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, canManageEmployee } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  rows: z.array(z.object({
    employeeId: z.string().min(1),
    status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'HALF_DAY', 'LEAVE']),
  })).min(1).max(500),
});

/**
 * Bulk attendance for a single day: one request marks many employees at once.
 * Same scope rules as the single-record route: HR admins cover everyone, Team Leaders their team/department,
 * and nobody marks their own attendance here. Existing records for that employee + day are updated in place.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { date, rows } = parsed.data;

    const dayStart = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(dayStart.getTime()) || dayStart.toISOString().slice(0, 10) !== date) return bad('Invalid date', 400);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    // Deduplicate by employee (last pick wins) so one person cannot get two records in the same request.
    const unique = new Map<string, { employeeId: string; status: string }>();
    for (const r of rows) unique.set(r.employeeId, r);
    const wanted = Array.from(unique.values());

    const allowed: typeof wanted = [];
    const skipped: string[] = [];
    for (const r of wanted) {
      if (await canManageEmployee(user, r.employeeId, { allowSelf: false })) allowed.push(r);
      else skipped.push(r.employeeId);
    }
    if (allowed.length === 0) return bad('Forbidden - you can only mark attendance for your team/department', 403);

    const empIds = allowed.map((r) => r.employeeId);
    const [existing, activeEmployees] = await Promise.all([
      prisma.attendanceRecord.findMany({ where: { employeeId: { in: empIds }, date: { gte: dayStart, lt: dayEnd } }, orderBy: { createdAt: 'asc' } }),
      prisma.employee.findMany({ where: { id: { in: empIds }, deletedAt: null }, select: { id: true } }),
    ]);
    const activeIds = new Set(activeEmployees.map((e) => e.id));
    const existingByEmp = new Map(existing.map((rec) => [rec.employeeId as string, rec]));

    let created = 0, updated = 0;
    const saved: { employeeId: string; status: string }[] = [];
    for (const r of allowed) {
      if (!activeIds.has(r.employeeId)) { skipped.push(r.employeeId); continue; }
      const rec = existingByEmp.get(r.employeeId);
      if (rec) {
        if (rec.status !== r.status) {
          await prisma.attendanceRecord.update({ where: { id: rec.id }, data: { status: r.status as any } });
          updated++;
        }
      } else {
        await prisma.attendanceRecord.create({ data: { employeeId: r.employeeId, date: dayStart, status: r.status as any } });
        created++;
      }
      saved.push(r);
    }

    await auditLog({
      actorId: user.id,
      action: 'BULK_ATTENDANCE',
      entityType: 'EmployeeAttendance',
      entityId: date,
      summary: `Bulk attendance ${date}: ${saved.length} employee(s) (${created} new, ${updated} changed)`,
      after: { date, saved, skipped: skipped.length },
    });
    return ok({ date, saved: saved.length, created, updated, skipped: skipped.length });
  } catch (e) { return handleApiError(e); }
}
