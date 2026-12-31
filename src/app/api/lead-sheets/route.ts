import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission, requireUser, isSuperAdmin } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { parseSpreadsheet, LeadSheetError } from '@/lib/xlsx';
import {
  mapColumns, mapRowToLead, LEAD_SHEET_SOURCE_NAME, LEAD_SHEET_VERTICALS, LEAD_SHEET_VERTICAL_AUTO,
} from '@/lib/lead-sheets';
import { isSheetColorConfigured } from '@/lib/google-sheet-colors';

export const dynamic = 'force-dynamic';
// Importing a full sheet (up to 2000 rows) creates person + lead + row records one by one.
export const maxDuration = 60;

/** Google Sheet link details shared by every sheet in the list (linked sheets only). */
function linkFields(s: {
  sourceType: string; sourceUrl: string | null; lastSyncedAt: Date | null; lastSyncAttemptAt: Date | null; lastSyncError: string | null;
  colorsSyncedAt: Date | null; colorsError: string | null;
}) {
  return {
    sourceType: s.sourceType,
    sourceUrl: s.sourceUrl,
    lastSyncedAt: s.lastSyncedAt,
    lastSyncAttemptAt: s.lastSyncAttemptAt,
    lastSyncError: s.lastSyncError,
    colorsSyncedAt: s.colorsSyncedAt,
    colorsError: s.colorsError,
    // Whether the server has a Google credential for reading cell colours (the key itself is never sent).
    colorsConfigured: isSheetColorConfigured(),
  };
}

/**
 * GET /api/lead-sheets
 * - Super Admin: every live sheet, who is granted on each, and the active user directory to pick from.
 * - Everyone else: only the sheets they were personally granted (grantee list is not exposed).
 *   No crm.* needed here: access is per person, so a grant works whatever the person's role.
 */
export async function GET() {
  try {
    const user = await requireUser();
    const admin = isSuperAdmin(user);

    if (!admin) {
      const sheets = await prisma.leadSheet.findMany({
        where: { deletedAt: null, access: { some: { userId: user.id } } },
        orderBy: { createdAt: 'desc' },
        include: { uploadedBy: { select: { id: true, name: true } } },
      });
      return ok({
        isAdmin: false,
        sheets: sheets.map((s) => ({
          id: s.id, name: s.name, fileName: s.fileName, columns: s.columns, rowCount: s.rowCount,
          leadsCreated: s.leadsCreated, createdAt: s.createdAt, uploadedBy: s.uploadedBy, grantedUserIds: [],
          ...linkFields(s),
        })),
        users: [],
      });
    }

    const [sheets, users] = await Promise.all([
      prisma.leadSheet.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        include: {
          uploadedBy: { select: { id: true, name: true } },
          access: { select: { userId: true } },
        },
      }),
      prisma.user.findMany({
        where: { deletedAt: null, status: 'ACTIVE' },
        select: {
          id: true, name: true, email: true,
          roles: { select: { role: { select: { name: true } } } },
          employee: { select: { department: true, designation: true } },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    return ok({
      isAdmin: true,
      sheets: sheets.map((s) => ({
        id: s.id, name: s.name, fileName: s.fileName, columns: s.columns, rowCount: s.rowCount,
        leadsCreated: s.leadsCreated, createdAt: s.createdAt, uploadedBy: s.uploadedBy,
        grantedUserIds: s.access.map((a) => a.userId),
        ...linkFields(s),
      })),
      // Super Admin sees every lead anyway, so granting them a sheet is pointless — leave them out of the picker.
      users: users
        .filter((u) => !u.roles.some((r) => r.role.name === 'Super Admin'))
        .map((u) => ({
          id: u.id, name: u.name, email: u.email,
          roles: u.roles.map((r) => r.role.name),
          department: u.employee?.department || null,
          designation: u.employee?.designation || null,
        })),
    });
  } catch (e) { return handleApiError(e); }
}

/**
 * POST /api/lead-sheets  (Super Admin only)
 * multipart/form-data: file (.xlsx / .csv / .tsv), name?, vertical? (AUTO or a CRM vertical)
 * Every data row becomes a CRM lead owned by the uploader; the full row (all columns) is stored
 * on the sheet. The new sheet is visible only to the uploader until they grant individuals access.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('admin.*'); // only Super Admin holds admin.*
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `lead-sheets:${user.id}`), limit: 12, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many uploads in a row. Wait a minute and try again.', 429);

    const form = await req.formData().catch(() => null);
    if (!form) return bad('Upload the file as multipart form data.', 400);
    const fileEntry = form.get('file');
    if (!fileEntry || typeof fileEntry === 'string') return bad('Choose an Excel (.xlsx) or CSV file to upload.', 400);
    const file = fileEntry as File;

    let parsed;
    try {
      const buffer = Buffer.from(await file.arrayBuffer());
      parsed = parseSpreadsheet(buffer, file.name || 'leads');
    } catch (e) {
      if (e instanceof LeadSheetError) return bad(e.message, 400);
      throw e;
    }

    const requestedVertical = String(form.get('vertical') || LEAD_SHEET_VERTICAL_AUTO).trim().toUpperCase();
    const defaultVertical = requestedVertical === LEAD_SHEET_VERTICAL_AUTO || (LEAD_SHEET_VERTICALS as readonly string[]).includes(requestedVertical)
      ? requestedVertical
      : LEAD_SHEET_VERTICAL_AUTO;
    const sheetName = (String(form.get('name') || '').trim() || (file.name || 'Lead sheet').replace(/\.[^.]+$/, '').trim() || 'Lead sheet').slice(0, 120);

    const columns = parsed.columns;
    const columnMap = mapColumns(columns);
    const mapped = parsed.rows.map((row) => ({ row, lead: mapRowToLead(row, columnMap, { defaultVertical }) }));

    // Reuse existing people (same normalised phone or email) in one lookup instead of per row.
    const phones = Array.from(new Set(mapped.map((m) => m.lead.phone).filter(Boolean)));
    const emails = Array.from(new Set(mapped.map((m) => m.lead.email).filter(Boolean)));
    const existing = (phones.length || emails.length)
      ? await prisma.person.findMany({
          where: { deletedAt: null, OR: [...(phones.length ? [{ phone: { in: phones } }] : []), ...(emails.length ? [{ email: { in: emails } }] : [])] },
          select: { id: true, phone: true, email: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];
    const personByPhone = new Map<string, string>();
    const personByEmail = new Map<string, string>();
    for (const p of existing) {
      // A person keeps their first (oldest) matching record so two rows of the same sheet land on one person.
      if (p.phone && !personByPhone.has(p.phone)) personByPhone.set(p.phone, p.id);
      if (p.email && !personByEmail.has(p.email.toLowerCase())) personByEmail.set(p.email.toLowerCase(), p.id);
    }

    const source = await prisma.leadSource.upsert({ where: { name: LEAD_SHEET_SOURCE_NAME }, update: {}, create: { name: LEAD_SHEET_SOURCE_NAME } });
    const sheet = await prisma.leadSheet.create({
      data: { name: sheetName, fileName: file.name || null, columns, rowCount: parsed.rows.length, uploadedById: user.id },
    });

    let leadsCreated = 0;
    let skipped = 0;
    const failures: { row: number; error: string }[] = [];

    for (let i = 0; i < mapped.length; i++) {
      const { row, lead } = mapped[i];
      if (!lead.usable) { skipped++; continue; }
      try {
        let personId = (lead.phone && personByPhone.get(lead.phone)) || (lead.email && personByEmail.get(lead.email)) || undefined;
        if (!personId) {
          const person = await prisma.person.create({
            data: { firstName: lead.firstName || 'Lead', lastName: lead.lastName || null, phone: lead.phone || null, email: lead.email || null },
            select: { id: true },
          });
          personId = person.id;
          if (lead.phone && !personByPhone.has(lead.phone)) personByPhone.set(lead.phone, personId);
          if (lead.email && !personByEmail.has(lead.email)) personByEmail.set(lead.email, personId);
        }
        const created = await prisma.lead.create({
          data: {
            personId,
            sourceId: source.id,
            ownerId: user.id,
            vertical: lead.vertical,
            status: 'NEW',
            interestedService: lead.interestedService || null,
            notes: lead.notes || null,
            sheetId: sheet.id,
          },
          select: { id: true },
        });
        await prisma.leadSheetRow.create({
          data: { sheetId: sheet.id, rowIndex: i, data: row, leadId: created.id },
        });
        leadsCreated++;
      } catch (rowError) {
        console.error('lead sheet row failed', i, rowError);
        failures.push({ row: i + 2, error: 'Could not be saved' }); // +2: 1-based row number, header is row 1
      }
    }

    if (leadsCreated === 0) {
      // Nothing usable came out of the file — don't leave an empty sheet behind.
      await prisma.leadSheet.delete({ where: { id: sheet.id } }).catch(() => null);
      return bad(
        skipped > 0
          ? 'No usable lead rows were found. Every row needs at least a name, phone number or email in a recognisable column (e.g. Name, Phone, Mobile, Email).'
          : 'None of the rows could be saved. Please try uploading the file again.',
        400,
      );
    }

    await prisma.leadSheet.update({ where: { id: sheet.id }, data: { rowCount: parsed.rows.length, leadsCreated } });
    await auditLog({
      actorId: user.id, action: 'CREATE', entityType: 'LeadSheet', entityId: sheet.id,
      summary: `Uploaded lead sheet "${sheetName}" (${file.name}): ${leadsCreated} leads from ${parsed.rows.length} rows, ${columns.length} columns`,
      after: { sheetId: sheet.id, fileName: file.name, rows: parsed.rows.length, leadsCreated, skipped, failed: failures.length, columns },
    });

    return ok({
      sheet: {
        id: sheet.id, name: sheet.name, fileName: sheet.fileName, columns, rowCount: parsed.rows.length,
        leadsCreated, createdAt: sheet.createdAt, uploadedBy: { id: user.id, name: user.name }, grantedUserIds: [],
      },
      summary: { rows: parsed.rows.length, leadsCreated, skipped, failed: failures.length, failures: failures.slice(0, 20), columns },
    }, 201);
  } catch (e) { return handleApiError(e); }
}
