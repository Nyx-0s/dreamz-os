import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { normaliseShiftStart, parseShiftStart } from '@/lib/attendance-policy';

// Optional per-employee shift start, "HH:MM" 24h IST. Empty string / null = office default (9:00 AM).
const shiftStartSchema = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v),
  z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour), for example 11:30').refine((v) => parseShiftStart(v) !== null, 'Shift start must be between 04:00 and 15:00').nullable().optional(),
);
const schema = z.object({ firstName: z.string().min(1), lastName: z.string().optional(), email: z.string().optional(), phone: z.string().optional(), department: z.string().optional(), designation: z.string().optional(), shiftStart: shiftStartSchema, status: z.string().optional() });

export async function GET() {
  try {
    // allow HRMS or academy to read employees for teacher assignment
    const { getSessionUser, hasPermission, isHrAdmin, scopedEmployeeIds } = await import('@/lib/rbac');
    const user = await getSessionUser();
    if (!user) throw new Error('UNAUTHORIZED');
    if (!hasPermission(user, 'hrms.*') && !hasPermission(user, 'academy.*')) throw new Error('FORBIDDEN');
    const sensitive = isHrAdmin(user) && hasPermission(user, 'hrms.*');
    // Non-HR-admin HRMS users (Team Leader / Employee) only see themselves and (for Team Leaders) their team/department.
    // Academy-only users keep the full picker (basic fields, no sensitive columns) for batch teacher assignment.
    const where: any = { deletedAt: null };
    if (hasPermission(user, 'hrms.*')) {
      const ids = await scopedEmployeeIds(user);
      if (ids !== null) where.id = { in: ids };
    }
    const employees = await prisma.employee.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true, userId: true, employeeCode: true, firstName: true, lastName: true, email: true, phone: true,
        department: true, designation: true, managerId: true, orgUnitId: true, joinDate: true, shiftStart: true, status: true,
        createdAt: true, updatedAt: true,
        // sensitive fields only for HR managers/admins
        salaryAmount: sensitive,
        bankAccountMasked: sensitive,
      },
    });
    return ok({ employees });
  }
  catch (e) { return handleApiError(e); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('hrms.*');
    const body = await req.json(); const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const data = { ...parsed.data, shiftStart: normaliseShiftStart(parsed.data.shiftStart), status: parsed.data.status || 'ACTIVE' };
    const employee = await prisma.employee.create({ data });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Employee', entityId: employee.id, summary: `Created employee ${employee.firstName}`, after: employee });
    return ok({ employee }, 201);
  } catch (e) { return handleApiError(e); }
}
