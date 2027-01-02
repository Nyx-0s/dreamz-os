import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ok, bad, handleApiError } from '@/lib/api';
import { requirePermission } from '@/lib/rbac';
import { auditLog } from '@/lib/audit';
import { checkRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { LeadSheetError } from '@/lib/xlsx';
import { LEAD_SHEET_VERTICALS, LEAD_SHEET_VERTICAL_AUTO } from '@/lib/lead-sheets';
import { parseGoogleSheetUrl, googleSheetViewUrl } from '@/lib/google-sheet';
import { prepareGoogleSheetLink, syncLeadSheet } from '@/lib/lead-sheet-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/lead-sheets/link  (Super Admin only)
 * JSON: { url, name?, vertical? }
 * Links a Google Sheet (shared as "Anyone with the link → Viewer") as a live lead sheet:
 * the tab is imported now and re-checked later. Visibility is per person exactly like an upload —
 * only the Super Admin and the people ticked for this sheet ever see it.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission('admin.*'); // only Super Admin holds admin.*
    const { assertSameOrigin } = await import('@/lib/csrf');
    assertSameOrigin(req);
    const rl = await checkRateLimit({ key: rateLimitKey(req, `lead-sheets-link:${user.id}`), limit: 8, windowMs: 60_000 });
    if (!rl.ok) return bad('Too many link attempts in a row. Wait a minute and try again.', 429);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') return bad('Send the Google Sheet link as JSON.', 400);
    const ref = parseGoogleSheetUrl(String((body as { url?: unknown }).url || ''));
    if (!ref) {
      return bad('Paste a link to a Google Sheet — it looks like https://docs.google.com/spreadsheets/d/…/edit. Make sure it is a normal Sheets link, not a published-to-web link.', 400);
    }

    const requestedVertical = String((body as { vertical?: unknown }).vertical || LEAD_SHEET_VERTICAL_AUTO).trim().toUpperCase();
    const defaultVertical = requestedVertical === LEAD_SHEET_VERTICAL_AUTO || (LEAD_SHEET_VERTICALS as readonly string[]).includes(requestedVertical)
      ? requestedVertical
      : LEAD_SHEET_VERTICAL_AUTO;
    const sheetName = (String((body as { name?: unknown }).name || '').trim() || 'Google Sheet leads').slice(0, 120);
    const viewUrl = googleSheetViewUrl(ref);

    // Check the link works before creating anything, so a private or wrong link leaves no sheet behind.
    try {
      await prepareGoogleSheetLink(ref);
    } catch (e) {
      if (e instanceof LeadSheetError) return bad(e.message, 400);
      throw e;
    }

    const sheet = await prisma.leadSheet.create({
      data: {
        name: sheetName,
        fileName: null,
        columns: [],
        sourceType: 'GOOGLE_SHEET',
        sourceSheetId: ref.spreadsheetId,
        sourceGid: ref.gid || '0',
        sourceUrl: viewUrl,
        defaultVertical,
        uploadedById: user.id,
      },
      select: { id: true, name: true, createdAt: true },
    });

    let summary;
    try {
      summary = await syncLeadSheet(sheet.id, { actorId: user.id });
    } catch (e) {
      // The link no longer works (or had no usable lead rows) — don't leave an empty sheet behind.
      await prisma.leadSheet.delete({ where: { id: sheet.id } }).catch(() => null);
      if (e instanceof LeadSheetError) return bad(e.message, 400);
      throw e;
    }

    if (summary.leadsCreated === 0) {
      await prisma.leadSheetRow.deleteMany({ where: { sheetId: sheet.id } }).catch(() => null);
      await prisma.leadSheet.delete({ where: { id: sheet.id } }).catch(() => null);
      return bad(
        summary.skipped > 0
          ? 'The Google Sheet is linked fine, but no usable lead rows were found. Every row needs at least a name, phone number or email in a recognisable column (e.g. Name, Phone, Mobile, Email).'
          : 'No usable lead rows were found in the Google Sheet yet. Add leads to the sheet and link it again.',
        400,
      );
    }

    await auditLog({
      actorId: user.id, action: 'CREATE', entityType: 'LeadSheet', entityId: sheet.id,
      summary: `Linked Google Sheet "${sheet.name}": ${summary.leadsCreated} leads from ${summary.rowCount} rows, ${summary.columns.length} columns`,
      after: { sheetId: sheet.id, sourceUrl: viewUrl, rowCount: summary.rowCount, leadsCreated: summary.leadsCreated, columns: summary.columns },
    }).catch(() => null);

    return ok({
      sheet: {
        id: sheet.id, name: sheet.name, fileName: null, columns: summary.columns, rowCount: summary.rowCount,
        leadsCreated: summary.leadsCreated, createdAt: sheet.createdAt, uploadedBy: { id: user.id, name: user.name },
        grantedUserIds: [], sourceType: 'GOOGLE_SHEET', sourceUrl: viewUrl,
        lastSyncedAt: summary.lastSyncedAt, lastSyncAttemptAt: summary.lastSyncedAt, lastSyncError: null,
      },
      summary: {
        rows: summary.rowCount, leadsCreated: summary.leadsCreated, skipped: summary.skipped, failed: summary.failed,
        failures: [], columns: summary.columns,
      },
    }, 201);
  } catch (e) { return handleApiError(e); }
}
