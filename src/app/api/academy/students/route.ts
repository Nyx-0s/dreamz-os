import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().optional(),
  phone: z.string().min(5),
  email: z.string().email().optional().or(z.literal('')),
  courseId: z.string().min(1),
  enrolledAt: z.string().optional(),
  feeReceived: z.coerce.number().nonnegative().optional(),
});

/**
 * Trainer / reception "Enter a student": creates (or reuses) the person and enrols them in the
 * course's general batch, recording the enrolment date (and fee received when given).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('academy.*');
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const d = parsed.data;

    const course = await prisma.course.findUnique({ where: { id: d.courseId } });
    if (!course) return bad('Course not found', 404);

    // One rolling "General" batch per course, created on demand so trainers never have to manage batches.
    const generalName = `${course.name} — General`;
    let batch = await prisma.batch.findFirst({ where: { courseId: course.id, name: generalName } });
    if (!batch) {
      batch = await prisma.batch.create({ data: { courseId: course.id, name: generalName, status: 'ACTIVE', startDate: new Date() } });
    }

    let person = await prisma.person.findFirst({ where: { phone: d.phone } });
    if (!person && d.email) person = await prisma.person.findFirst({ where: { email: d.email } });
    if (!person) {
      person = await prisma.person.create({
        data: { firstName: d.firstName.trim(), lastName: d.lastName?.trim() || null, phone: d.phone.trim(), email: d.email || null },
      });
    }

    const existing = await prisma.enrollment.findUnique({ where: { personId_batchId: { personId: person.id, batchId: batch.id } } });
    if (existing) return bad('This student is already enrolled in this course', 409);

    const enrolledAt = d.enrolledAt ? new Date(d.enrolledAt) : new Date();
    if (Number.isNaN(enrolledAt.getTime())) return bad('Invalid enrolment date', 400);

    const enrollment = await prisma.enrollment.create({
      data: {
        personId: person.id,
        batchId: batch.id,
        status: 'ENROLLED',
        enrolledAt,
        feeAmount: d.feeReceived != null ? d.feeReceived : null,
      },
      include: { person: true, batch: { include: { course: true } } },
    });
    await auditLog({ actorId: user.id, action: 'CREATE', entityType: 'Enrollment', entityId: enrollment.id, summary: `Entered student ${person.firstName} ${person.lastName || ''} into ${course.name}` });
    return ok({ enrollment }, 201);
  } catch (e) { return handleApiError(e); }
}
