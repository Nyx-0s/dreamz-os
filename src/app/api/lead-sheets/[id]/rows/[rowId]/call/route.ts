import { NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requireUser, isSuperAdmin, type SessionUser } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { pickPhone, SHEET_ROW_LEAD_SELECT, rowWorkPayload } from '@/lib/lead-sheet-work';

export const dynamic = 'force-dynamic';

const callSchema = z.object({
  phoneNumber: z.string().max(40).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

/** Anyone who can open the sheet (Super Admin or a personally granted person) can log the call. */
async function loadRowForUser(user: SessionUser, sheetId: string, rowId: string) {
  const admin = isSuperAdmin(user);
  const sheet = await prisma.leadSheet.findUnique({
    where: { id: sheetId },
    select: { id: true, name: true, deletedAt: true, access: { select: { userId: true } } },
  });
  if (!sheet || sheet.deletedAt) return { error: bad('Sheet not found', 404) } as const;
  if (!admin && !sheet.access.some((a) => a.userId === user.id)) return { error: bad('Forbidden', 403) } as const;
  const row = await prisma.leadSheetRow.findFirst({
    where: { id: rowId, sheetId: sheet.id },
    include: {
      lead: {
        select: {
          ...SHEET_ROW_LEAD_SELECT,
          personId: true,
          person: { select: { firstName: true, lastName: true, phone: true, email: true } },
        },
      },
    },
  });
  if (!row) return { error: bad('Row not found', 404) } as const;
  return { sheet, row } as const;
}

/**
 * POST /api/lead-sheets/[id]/rows/[rowId]/call
 * Records that the telecaller pressed "Call" on this row:
 *   body { phoneNumber?, notes? }
 * - stamps the row (calledAt, callCount += 1)
 * - adds an OUTBOUND CALL interaction on the linked CRM lead (when the row has a live lead)
 * - adds a CallLog for the caller's linked employee record (when the account has one)
 * No crm.* / calls.* permission is needed — access to the sheet is the permission, and the call is
 * always logged against the signed-in caller.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; rowId: string }> }) {
  try {
    const { id, rowId } = await params;
    const user = await requireUser();
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);

    const parsed = callSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return bad('Validation failed', 400, parsed.error.flatten());
    const notes = (parsed.data.notes || '').trim() || null;

    const found = await loadRowForUser(user, id, rowId);
    if ('error' in found) return found.error;
    const { sheet, row } = found;
    const lead = row.lead;
    const liveLead = lead && !lead.deletedAt ? lead : null;

    // Phone: what the caller dialled, else the phone on the sheet row, else the CRM lead's phone.
    const fromRow = pickPhone((row.data || {}) as Record<string, unknown>);
    const phoneNumber = (parsed.data.phoneNumber || '').trim() || fromRow.value || liveLead?.person?.phone || '';
    if (!phoneNumber) return bad('This row has no phone number to log a call against.', 400);

    const contactName = liveLead?.person
      ? `${liveLead.person.firstName || ''} ${liveLead.person.lastName || ''}`.trim() || null
      : null;
    const now = new Date();

    const self = await prisma.employee.findFirst({ where: { userId: user.id, deletedAt: null }, select: { id: true } });

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.leadSheetRow.update({
        where: { id: row.id },
        data: { calledAt: now, callCount: { increment: 1 } },
        include: { lead: { select: SHEET_ROW_LEAD_SELECT } },
      });

      let interactionId: string | null = null;
      if (liveLead) {
        const interaction = await tx.interaction.create({
          data: {
            leadId: liveLead.id,
            personId: liveLead.personId || null,
            userId: user.id,
            type: 'CALL',
            direction: 'OUTBOUND',
            subject: `Outbound call from sheet "${sheet.name}"`,
            content: notes,
            occurredAt: now,
          },
        });
        interactionId = interaction.id;
      }

      let callLogId: string | null = null;
      if (self) {
        const log = await tx.callLog.create({
          data: {
            employeeId: self.id,
            direction: 'OUTBOUND',
            phoneNumber,
            contactName,
            startedAt: now,
            durationSeconds: 0,
            status: 'LOGGED',
            notes,
            metadata: {
              source: 'lead-sheet',
              sheetId: sheet.id,
              sheetName: sheet.name,
              rowId: row.id,
              leadId: liveLead?.id || null,
            },
          },
        });
        callLogId = log.id;
      }

      return { updated, interactionId, callLogId };
    });

    await auditLog({
      actorId: user.id, action: 'CREATE', entityType: 'LeadSheetRowCall', entityId: row.id,
      summary: `Call logged from sheet "${sheet.name}" row ${row.rowIndex + 2} (${phoneNumber})`,
      after: { sheetId: sheet.id, rowId: row.id, leadId: liveLead?.id || null, interactionId: result.interactionId, callLogId: result.callLogId },
    });

    const remarkBy = result.updated.remarkById
      ? await prisma.user.findUnique({ where: { id: result.updated.remarkById }, select: { id: true, name: true } })
      : null;

    return ok({
      row: rowWorkPayload(result.updated, remarkBy),
      phoneNumber,
      interactionId: result.interactionId,
      callLogId: result.callLogId,
      employeeLinked: !!self,
      message: self
        ? 'Call recorded in CRM.'
        : 'Call recorded on the lead — link an employee record to this account to also save it in the call log.',
    }, 201);
  } catch (e) { return handleApiError(e); }
}
