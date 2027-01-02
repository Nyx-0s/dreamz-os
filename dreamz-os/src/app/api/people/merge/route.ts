import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, isManagerRole } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';

const schema = z.object({
  primaryPersonId: z.string().min(1),
  duplicatePersonId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('crm.*');
    if (!isManagerRole(user)) return bad('Only managers/admin can merge records', 403);
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const { primaryPersonId, duplicatePersonId } = parsed.data;
    if (primaryPersonId === duplicatePersonId) return bad('Cannot merge same person', 400);

    const [primary, dup] = await Promise.all([
      prisma.person.findUnique({ where: { id: primaryPersonId } }),
      prisma.person.findUnique({ where: { id: duplicatePersonId } }),
    ]);
    if (!primary || !dup) return bad('Person not found', 404);

    await prisma.$transaction(async (tx) => {
      await tx.lead.updateMany({ where: { personId: duplicatePersonId }, data: { personId: primaryPersonId } });
      await tx.caseRecord.updateMany({ where: { personId: duplicatePersonId }, data: { personId: primaryPersonId } });
      await tx.enrollment.updateMany({ where: { personId: duplicatePersonId }, data: { personId: primaryPersonId } });
      await tx.documentLink.updateMany({ where: { personId: duplicatePersonId }, data: { personId: primaryPersonId } });
      await tx.payment.updateMany({ where: { personId: duplicatePersonId }, data: { personId: primaryPersonId } });
      // if duplicate has beneficiary/volunteer and primary doesn't, move them; else keep primary
      const primaryBeneficiary = await tx.beneficiary.findUnique({ where: { personId: primaryPersonId } });
      const dupBeneficiary = await tx.beneficiary.findUnique({ where: { personId: duplicatePersonId } });
      if (!primaryBeneficiary && dupBeneficiary) await tx.beneficiary.update({ where: { id: dupBeneficiary.id }, data: { personId: primaryPersonId } });
      else if (primaryBeneficiary && dupBeneficiary) await tx.beneficiary.delete({ where: { id: dupBeneficiary.id } });
      const primaryVolunteer = await tx.volunteer.findUnique({ where: { personId: primaryPersonId } });
      const dupVolunteer = await tx.volunteer.findUnique({ where: { personId: duplicatePersonId } });
      if (!primaryVolunteer && dupVolunteer) await tx.volunteer.update({ where: { id: dupVolunteer.id }, data: { personId: primaryPersonId } });
      else if (primaryVolunteer && dupVolunteer) await tx.volunteer.delete({ where: { id: dupVolunteer.id } });

      await tx.person.update({
        where: { id: primaryPersonId },
        data: {
          email: primary.email || dup.email,
          phone: primary.phone || dup.phone,
          lastName: primary.lastName || dup.lastName,
          city: primary.city || dup.city,
          state: primary.state || dup.state,
          country: primary.country || dup.country,
          notes: [primary.notes, dup.notes ? `[Merged from ${dup.id}] ${dup.notes}` : null].filter(Boolean).join('\n'),
        },
      });
      await tx.person.update({ where: { id: duplicatePersonId }, data: { deletedAt: new Date(), notes: `Merged into ${primaryPersonId}` } });
    });

    await auditLog({ actorId: user.id, action: 'MERGE', entityType: 'Person', entityId: primaryPersonId, summary: `Merged person ${duplicatePersonId} into ${primaryPersonId}`, before: { duplicatePersonId }, after: { primaryPersonId } });
    return ok({ success: true, primaryPersonId, duplicatePersonId });
  } catch (e) { return handleApiError(e); }
}
