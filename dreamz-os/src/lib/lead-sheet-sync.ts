/**
 * Live sync for lead sheets that are linked to a Google Sheet.
 *
 * A linked sheet is re-read from Google's CSV export of its tab:
 *   - rows that are not stored yet become new CRM leads (same mapping as an Excel upload);
 *   - the last few stored rows plus new rows are compared with the sheet, so a row edited upstream
 *     is refreshed in the sheet viewer — the CRM lead itself is never overwritten (staff may have
 *     worked on it: status, notes, owner);
 *   - rows removed from the Google Sheet are left in the CRM, nothing is ever deleted by a sync.
 *
 * Requires the Google Sheet to be shared as "Anyone with the link → Viewer" (no Google account
 * or API key needed). The fetch address is always built from docs.google.com + the stored id.
 */
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { auditLog } from './audit';
import {
  fetchGoogleSheetColors, sameColors, type CellColors, type ColorFetchResult,
} from './google-sheet-colors';
import {
  parseSpreadsheet, LeadSheetError, MAX_LINKED_SHEET_BYTES, MAX_LINKED_SHEET_ROWS,
} from './xlsx';
import {
  mapColumns, mapRowToLead, LEAD_SHEET_SOURCE_NAME, LEAD_SHEET_VERTICALS, LEAD_SHEET_VERTICAL_AUTO,
} from './lead-sheets';
import {
  googleSheetCsvUrl, rowsEqual, remapRowToColumns, columnsChanged, type GoogleSheetRef,
} from './google-sheet';

const UA = 'Mozilla/5.0 (compatible; DreamzOS/1.0; +https://www.dreamzpower.xyz)';
const FETCH_TIMEOUT_MS = 25_000;

/** New rows plus this many already-stored rows are re-read on each sync (catches edits to recent rows). */
export const SYNC_OVERLAP_ROWS = 10;
/** Opening the Sheets page re-checks a linked sheet at most this often. */
export const AUTO_SYNC_STALE_MS = 45_000;

export type LinkedSheetSyncSummary = {
  sheetId: string;
  /** New CRM leads created from rows that were not in the sheet before. */
  added: number;
  /** Stored rows whose cells changed in the Google Sheet (viewer data refreshed; CRM leads untouched). */
  updated: number;
  /** Rows checked that were already stored and unchanged. */
  unchanged: number;
  /** Rows with no name, phone number or email — not imported. */
  skipped: number;
  /** Rows that could not be saved on this pass; they are retried on the next sync. */
  failed: number;
  /** Data rows in the Google Sheet at this sync. */
  rowCount: number;
  /** CRM leads linked to this sheet in total. */
  leadsCreated: number;
  columns: string[];
  lastSyncedAt: string;
  /** Cell colours read from the Google Sheet on this sync ("not_configured" until a Google credential is added). */
  colors: 'ok' | 'not_configured' | 'error';
  /** Stored rows whose cell colours changed on this sync. */
  colorsUpdated: number;
  /** Why reading colours failed (shown in the sheet viewer); null when it worked. */
  colorsError: string | null;
};

function friendly(message: string): string {
  return message
    .replace(/\bThis file\b/g, 'The Google Sheet')
    .replace(/\bThe file\b/g, 'The Google Sheet')
    .replace(/\bthis file\b/g, 'this Google Sheet')
    .replace(/\bthe file\b/g, 'the Google Sheet');
}

/** Share/access guidance shown whenever Google will not hand over the CSV. */
const SHARE_HELP =
  'Open the Google Sheet → Share → General access → "Anyone with the link" (Viewer), then press Sync now.';

/** Download the tab as CSV text. Throws LeadSheetError with a message that can be shown to the user. */
export async function fetchGoogleSheetCsv(ref: GoogleSheetRef, fetchImpl: typeof fetch = fetch): Promise<string> {
  const url = googleSheetCsvUrl(ref);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(url, {
      cache: 'no-store',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': UA, Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.5' },
    });
  } catch {
    throw new LeadSheetError('Could not reach Google Sheets. Check the connection and try again.');
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404) {
    throw new LeadSheetError('That Google Sheet was not found. Check that the link is right and the sheet still exists, then re-link it.');
  }
  if (res.status === 400) {
    throw new LeadSheetError(`Google Sheets could not read that tab. Open the Google Sheet, click the tab you want, copy its link again and re-link it.`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 302) {
    throw new LeadSheetError(`Google refused access to this sheet. ${SHARE_HELP}`);
  }
  if (!res.ok) {
    throw new LeadSheetError(`Google Sheets answered with an error (${res.status}). Try again in a moment.`);
  }

  const tooBig = `This Google Sheet is larger than ${MAX_LINKED_SHEET_BYTES / 1048576} MB — the most a linked sheet can hold. Remove very old rows from the Google Sheet and try again.`;
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_LINKED_SHEET_BYTES) throw new LeadSheetError(tooBig);

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_LINKED_SHEET_BYTES) throw new LeadSheetError(tooBig);

  const text = buffer.toString('utf8');
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const head = text.slice(0, 200).trimStart().toLowerCase();
  // A sheet that is not link-shared (or a link to something else) comes back as a Google sign-in page.
  if (contentType.includes('text/html') || head.startsWith('<!doctype html') || head.startsWith('<html')) {
    throw new LeadSheetError(`This Google Sheet is not shared for viewing. ${SHARE_HELP}`);
  }
  return text;
}

type SyncOptions = {
  fetchImpl?: typeof fetch;
  /** Who pressed Sync (null for the daily cron). Recorded on the audit entry. */
  actorId?: string | null;
};

/** Compare two rows on the sheet's current columns only (stale extra keys from an old header are ignored). */
function sameForColumns(a: Record<string, unknown>, b: Record<string, unknown>, cols: string[]): boolean {
  for (const col of cols) {
    if (String(a?.[col] ?? '') !== String(b?.[col] ?? '')) return false;
  }
  return true;
}

export type PreparedLink = {
  ref: GoogleSheetRef;
  text: string;
};

/** Check a link before a sheet is created: download + parse once, so a bad link never leaves a sheet behind. */
export async function prepareGoogleSheetLink(ref: GoogleSheetRef, fetchImpl: typeof fetch = fetch): Promise<PreparedLink> {
  const text = await fetchGoogleSheetCsv(ref, fetchImpl);
  try {
    parseSpreadsheet(Buffer.from(text, 'utf8'), 'google-sheet.csv', {
      maxBytes: MAX_LINKED_SHEET_BYTES, maxRows: MAX_LINKED_SHEET_ROWS,
    });
  } catch (e) {
    if (e instanceof LeadSheetError) throw new LeadSheetError(friendly(e.message));
    throw e;
  }
  return { ref, text };
}

/**
 * Re-read a linked sheet and bring in anything new. A failure is stored on the sheet
 * (`lastSyncError`) and rethrown as a LeadSheetError whose message can be shown to the user.
 */
export async function syncLeadSheet(sheetId: string, opts: SyncOptions = {}): Promise<LinkedSheetSyncSummary> {
  try {
    return await runSync(sheetId, opts);
  } catch (e) {
    const message = e instanceof LeadSheetError ? e.message : 'Could not sync with Google Sheets right now. Try again in a moment.';
    if (!(e instanceof LeadSheetError)) console.error('lead sheet sync failed', sheetId, e);
    await prisma.leadSheet.update({
      where: { id: sheetId },
      data: { lastSyncError: message.slice(0, 300), lastSyncAttemptAt: new Date() },
    }).catch(() => null);
    throw e instanceof LeadSheetError ? e : new LeadSheetError(message);
  }
}

async function runSync(sheetId: string, opts: SyncOptions): Promise<LinkedSheetSyncSummary> {
  const sheet = await prisma.leadSheet.findUnique({ where: { id: sheetId } });
  if (!sheet || sheet.deletedAt) throw new LeadSheetError('This sheet no longer exists.');
  if (sheet.sourceType !== 'GOOGLE_SHEET' || !sheet.sourceSheetId) {
    throw new LeadSheetError('This sheet was uploaded as a file, not linked to a Google Sheet.');
  }
  const startedAt = new Date();
  const ref: GoogleSheetRef = { spreadsheetId: sheet.sourceSheetId, gid: sheet.sourceGid || null };
  const text = await fetchGoogleSheetCsv(ref, opts.fetchImpl || fetch);

  // Rows already stored decide where this sync starts: re-read the last few stored rows, then everything after them.
  const existingRows = await prisma.leadSheetRow.findMany({
    where: { sheetId },
    select: { id: true, rowIndex: true, data: true, leadId: true },
  });
  const existingByIndex = new Map<number, { id: string; rowIndex: number; data: unknown; leadId: string | null }>();
  let maxIndex = -1;
  for (const r of existingRows) {
    existingByIndex.set(r.rowIndex, r);
    if (r.rowIndex > maxIndex) maxIndex = r.rowIndex;
  }
  const rowOffset = Math.max(0, maxIndex + 1 - SYNC_OVERLAP_ROWS);

  let parsed;
  try {
    parsed = parseSpreadsheet(Buffer.from(text, 'utf8'), 'google-sheet.csv', {
      maxBytes: MAX_LINKED_SHEET_BYTES, maxRows: MAX_LINKED_SHEET_ROWS, rowOffset,
    });
  } catch (e) {
    if (e instanceof LeadSheetError) throw new LeadSheetError(friendly(e.message));
    throw e;
  }

  const startIndex = parsed.rowOffset || 0;
  const columns = parsed.columns;
  const oldColumns = Array.isArray(sheet.columns) ? (sheet.columns as string[]) : [];
  const headerChanged = columnsChanged(oldColumns, columns);
  const requestedVertical = String(sheet.defaultVertical || LEAD_SHEET_VERTICAL_AUTO).trim().toUpperCase();
  const defaultVertical = requestedVertical === LEAD_SHEET_VERTICAL_AUTO || (LEAD_SHEET_VERTICALS as readonly string[]).includes(requestedVertical)
    ? requestedVertical
    : LEAD_SHEET_VERTICAL_AUTO;
  const columnMap = mapColumns(columns);
  const mapped = parsed.rows.map((row, i) => ({
    index: startIndex + i,
    row,
    lead: mapRowToLead(row, columnMap, { defaultVertical }),
  }));
  const totalDataRows = startIndex + parsed.rows.length;

  // Cell colours come from a separate Google API call (the CSV export has values only). A failure here
  // never blocks the value sync: rows keep their last known colours and the reason is shown in the viewer.
  let colorResult: ColorFetchResult;
  try {
    colorResult = await fetchGoogleSheetColors(ref, {
      columns, lastRow: totalDataRows + 6, fetchImpl: opts.fetchImpl || fetch,
    });
  } catch {
    colorResult = { status: 'error', message: 'Could not read cell colours from the Google Sheet. Press Sync now again in a moment.' };
  }
  let colorFormats: (CellColors | null)[] | null = null;
  if (colorResult.status === 'ok') {
    if (colorResult.formats.length !== totalDataRows) {
      colorResult = {
        status: 'error',
        message: 'The colours in the Google Sheet could not be lined up with the rows (the sheet may have changed mid-sync). Press Sync now again.',
      };
    } else {
      colorFormats = colorResult.formats;
    }
  }

  // Reuse people already in the CRM (same normalised phone or email) with one lookup for the whole batch.
  const phones = Array.from(new Set(mapped.map((m) => m.lead.phone).filter(Boolean)));
  const emails = Array.from(new Set(mapped.map((m) => m.lead.email).filter(Boolean)));
  const existingPeople = (phones.length || emails.length)
    ? await prisma.person.findMany({
        where: {
          deletedAt: null,
          OR: [
            ...(phones.length ? [{ phone: { in: phones } }] : []),
            ...(emails.length ? [{ email: { in: emails } }] : []),
          ],
        },
        select: { id: true, phone: true, email: true },
        orderBy: { createdAt: 'asc' },
      })
    : [];
  const personByPhone = new Map<string, string>();
  const personByEmail = new Map<string, string>();
  for (const p of existingPeople) {
    if (p.phone && !personByPhone.has(p.phone)) personByPhone.set(p.phone, p.id);
    if (p.email && !personByEmail.has(p.email.toLowerCase())) personByEmail.set(p.email.toLowerCase(), p.id);
  }
  const source = await prisma.leadSource.upsert({
    where: { name: LEAD_SHEET_SOURCE_NAME }, update: {}, create: { name: LEAD_SHEET_SOURCE_NAME },
  });

  let added = 0;
  let updated = 0;
  let unchanged = 0;
  let skipped = 0;
  let failed = 0;

  for (const { index, row, lead } of mapped) {
    const ex = existingByIndex.get(index) || null;
    let rowId: string | null = ex ? ex.id : null;
    const hasLead = !!(ex && ex.leadId);

    if (ex) {
      // The CRM lead keeps whatever staff changed on it; only the stored sheet row is refreshed.
      const stored = (ex.data || {}) as Record<string, unknown>;
      const rekeyed = headerChanged ? remapRowToColumns(stored, oldColumns, columns) : null;
      const current: Record<string, unknown> = rekeyed || stored;
      const changed = !sameForColumns(current, row, columns);
      // After a header rename the stored row is re-keyed in place (same values, new column names).
      const rekeyOnly = !!rekeyed && !rowsEqual(stored, rekeyed);
      if (changed) {
        try {
          await prisma.leadSheetRow.update({ where: { id: ex.id }, data: { data: row } });
          updated++;
        } catch (rowError) {
          console.error('lead sheet sync row update failed', index, rowError);
          failed++;
          continue;
        }
      } else if (rekeyOnly && rekeyed) {
        try {
          await prisma.leadSheetRow.update({ where: { id: ex.id }, data: { data: rekeyed } });
        } catch (rowError) {
          console.error('lead sheet sync row re-key failed', index, rowError);
          failed++;
          continue;
        }
      }
      if (hasLead) {
        if (!changed) unchanged++;
        continue;
      }
      // A stored row without a lead means an earlier attempt failed — try creating the lead again.
      if (!lead.usable) { skipped++; continue; }
    } else {
      if (!lead.usable) { skipped++; continue; }
      try {
        // Claim the row index first; the unique (sheetId, rowIndex) key makes a parallel sync a no-op here.
        const createdRow = await prisma.leadSheetRow.create({
          data: { sheetId, rowIndex: index, data: row }, select: { id: true },
        });
        rowId = createdRow.id;
      } catch (rowError) {
        if ((rowError as { code?: string })?.code === 'P2002') continue;
        console.error('lead sheet sync row create failed', index, rowError);
        failed++;
        continue;
      }
    }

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
          ownerId: sheet.uploadedById || undefined,
          vertical: lead.vertical,
          status: 'NEW',
          interestedService: lead.interestedService || null,
          notes: lead.notes || null,
          sheetId,
        },
        select: { id: true },
      });
      await prisma.leadSheetRow.update({ where: { id: rowId as string }, data: { leadId: created.id } });
      added++;
    } catch (rowError) {
      console.error('lead sheet sync lead create failed', index, rowError);
      failed++;
    }
  }

  // Second pass: copy the sheet's cell colours onto every stored row whose colours differ.
  // Existing rows outside this sync's window are refreshed too, so a colour change anywhere shows up.
  let colorsUpdated = 0;
  if (colorFormats) {
    const colorRows = await prisma.leadSheetRow.findMany({
      where: { sheetId },
      select: { id: true, rowIndex: true, format: true },
    });
    for (const r of colorRows) {
      if (r.rowIndex < 0 || r.rowIndex >= colorFormats.length) continue;
      const fmt = colorFormats[r.rowIndex] ?? null;
      if (sameColors(r.format, fmt)) continue;
      try {
        await prisma.leadSheetRow.update({ where: { id: r.id }, data: { format: fmt ?? Prisma.DbNull } });
        colorsUpdated++;
      } catch (colorError) {
        console.error('lead sheet sync colour update failed', r.rowIndex, colorError);
      }
    }
  }

  const now = new Date();
  const rowCount = totalDataRows;
  const leadsCreated = await prisma.leadSheetRow.count({ where: { sheetId, leadId: { not: null } } });
  const colorsError = colorResult.status === 'error' ? colorResult.message.slice(0, 300) : null;
  await prisma.leadSheet.update({
    where: { id: sheetId },
    data: {
      columns, rowCount, leadsCreated, lastSyncedAt: now, lastSyncAttemptAt: startedAt, lastSyncError: null,
      ...(colorResult.status === 'not_configured'
        ? {} // no colour credential yet: leave any previous colour state untouched
        : { colorsSyncedAt: colorResult.status === 'ok' ? now : undefined, colorsError }),
    },
  });

  if (added > 0 || updated > 0 || headerChanged) {
    await auditLog({
      actorId: opts.actorId ?? null,
      action: added > 0 ? 'CREATE' : 'UPDATE',
      entityType: 'LeadSheet',
      entityId: sheetId,
      summary: `Synced Google Sheet "${sheet.name}": ${added} new lead${added === 1 ? '' : 's'}, ${updated} row${updated === 1 ? '' : 's'} updated${failed ? `, ${failed} failed` : ''}`,
      after: { sheetId, added, updated, unchanged, skipped, failed, rowCount, leadsCreated },
    }).catch(() => null);
  }

  return {
    sheetId, added, updated, unchanged, skipped, failed,
    rowCount, leadsCreated, columns, lastSyncedAt: now.toISOString(),
    colors: colorResult.status, colorsUpdated, colorsError,
  };
}
