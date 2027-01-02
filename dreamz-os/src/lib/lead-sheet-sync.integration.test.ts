import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { syncLeadSheet, fetchGoogleSheetCsv, SYNC_OVERLAP_ROWS } from './lead-sheet-sync';
import { LeadSheetError } from './xlsx';

/**
 * DB-backed tests for the Google-Sheet link sync (skipped when Postgres is not running).
 * Google is replaced by a fake fetch, so no internet is needed; everything created here is
 * tagged with `stamp` and removed in afterAll.
 */
const prisma = new PrismaClient();
let dbAvailable = true;
const stamp = Date.now().toString(36);
const SHEET_ID = 'TESTspreadsheetid_1234567890abcdef';
const sheetIds: string[] = [];
const userIds: string[] = [];
let ownerId = '';

type FetchCall = { url: string };
function fakeFetch(make: () => Response, calls: FetchCall[] = []): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    calls.push({ url: String(input) });
    return make();
  }) as unknown as typeof fetch;
}
function csv(text: string, status = 200, contentType = 'text/csv; charset=utf-8') {
  return new Response(text, { status, headers: { 'content-type': contentType } });
}

async function makeLinkedSheet(name: string, vertical = 'AUTO') {
  const sheet = await prisma.leadSheet.create({
    data: {
      name: `GS ${stamp} ${name}`, columns: [], sourceType: 'GOOGLE_SHEET', sourceSheetId: SHEET_ID, sourceGid: '0',
      sourceUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0`, defaultVertical: vertical, uploadedById: ownerId,
    },
  });
  sheetIds.push(sheet.id);
  return sheet;
}

async function leadsOf(sheetId: string) {
  return prisma.lead.findMany({
    where: { sheetId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, status: true, vertical: true, notes: true, interestedService: true, person: { select: { firstName: true, lastName: true, phone: true, email: true } } },
  });
}

async function cleanup() {
  if (!dbAvailable) return;
  const ids = [...sheetIds];
  const leads = ids.length ? await prisma.lead.findMany({ where: { sheetId: { in: ids } }, select: { id: true, personId: true } }) : [];
  const leadIds = leads.map((l) => l.id);
  const personIds = Array.from(new Set(leads.map((l) => l.personId)));
  await prisma.auditLog.deleteMany({
    where: { OR: [{ entityId: { in: ids } }, { summary: { contains: `GS ${stamp}` } }] },
  }).catch(() => null);
  if (ids.length) {
    await prisma.leadSheetRow.deleteMany({ where: { sheetId: { in: ids } } });
    if (leadIds.length) await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
    for (const pid of personIds) {
      const left = await prisma.lead.count({ where: { personId: pid } });
      const cases = await prisma.caseRecord.count({ where: { personId: pid } });
      if (left === 0 && cases === 0) await prisma.person.deleteMany({ where: { id: pid } }).catch(() => null);
    }
    await prisma.leadSheetAccess.deleteMany({ where: { sheetId: { in: ids } } });
    await prisma.leadSheet.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.leadSource.deleteMany({ where: { name: 'Excel Upload', leads: { none: {} } } }).catch(() => null);
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => null);
}

beforeAll(async () => {
  try { await prisma.$queryRaw`SELECT 1`; } catch { dbAvailable = false; return; }
  const user = await prisma.user.create({ data: { email: `gs-sync-${stamp}@test.local`, name: 'GS Sync Test', passwordHash: 'x' } });
  ownerId = user.id;
  userIds.push(user.id);
});

afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('Google Sheet CSV fetch', () => {
  it('asks docs.google.com gviz for the tab as CSV', async () => {
    const calls: FetchCall[] = [];
    const text = await fetchGoogleSheetCsv({ spreadsheetId: SHEET_ID, gid: '7' }, fakeFetch(() => csv('Name\nA\n'), calls));
    expect(text).toBe('Name\nA\n');
    expect(calls[0].url).toBe(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&gid=7`);
  });

  it('explains sharing and missing-sheet problems in plain language', async () => {
    await expect(fetchGoogleSheetCsv({ spreadsheetId: SHEET_ID, gid: null }, fakeFetch(() => csv('<!DOCTYPE html><html><body>Sign in</body></html>', 200, 'text/html; charset=utf-8'))))
      .rejects.toThrow(/Anyone with the link/);
    await expect(fetchGoogleSheetCsv({ spreadsheetId: SHEET_ID, gid: null }, fakeFetch(() => csv('not found', 404, 'text/html'))))
      .rejects.toThrow(/not found/i);
    await expect(fetchGoogleSheetCsv({ spreadsheetId: SHEET_ID, gid: null }, fakeFetch(() => csv('nope', 403))))
      .rejects.toThrow(/refused access/);
    await expect(fetchGoogleSheetCsv({ spreadsheetId: SHEET_ID, gid: null }, fakeFetch(() => csv('busy', 500))))
      .rejects.toThrow(/answered with an error \(500\)/);
  });
});

describe('Google Sheet link sync', () => {
  it('adds only new rows, refreshes edited cells, never overwrites CRM edits and never deletes leads', async () => {
    if (!dbAvailable) return;
    const sheet = await makeLinkedSheet('Basic');
    const header = 'Name,Phone,Email,Course,City';
    const csv1 = [
      header,
      `Aman Test,9876500001,aman.${stamp}@test.local,IELTS coaching,Rohtak`,
      `Bina Test,,bina.${stamp}@test.local,Study Visa Canada,Sonipat`,
      `Chetan Test,+91 98765 00003,chet.${stamp}@test.local,MBBS in Russia,Panipat`,
    ].join('\n');

    const first = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv1)), actorId: ownerId });
    expect(first).toMatchObject({ added: 3, updated: 0, unchanged: 0, skipped: 0, failed: 0, rowCount: 3, leadsCreated: 3 });
    expect(first.columns).toEqual(['Name', 'Phone', 'Email', 'Course', 'City']);

    const leads = await leadsOf(sheet.id);
    expect(leads).toHaveLength(3);
    expect(leads[0].vertical).toBe('ACADEMY');
    expect(leads[1].vertical).toBe('IMMIGRATION');
    expect(leads[2].vertical).toBe('MBBS');
    expect(leads[0].interestedService).toBe('IELTS coaching');
    expect(leads[0].person).toMatchObject({ firstName: 'Aman', lastName: 'Test', phone: '9876500001', email: `aman.${stamp}@test.local` });
    expect(leads[0].notes).toContain('City: Rohtak');

    // Second run with the same sheet: nothing new.
    const again = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv1)) });
    expect(again).toMatchObject({ added: 0, updated: 0, unchanged: 3, skipped: 0, failed: 0, leadsCreated: 3 });
    expect(await leadsOf(sheet.id)).toHaveLength(3);

    // Staff work on lead A in CRM.
    await prisma.lead.update({ where: { id: leads[0].id }, data: { status: 'CONTACTED', notes: 'Called - will visit Monday' } });

    // Upstream: row B's city changes, row D is new, row E has nothing usable.
    const csv2 = [
      header,
      `Aman Test,9876500001,aman.${stamp}@test.local,IELTS coaching,Rohtak`,
      `Bina Test,,bina.${stamp}@test.local,Study Visa Canada,Panipat`,
      `Chetan Test,+91 98765 00003,chet.${stamp}@test.local,MBBS in Russia,Panipat`,
      `Deepa Test,,deepa.${stamp}@test.local,German A1,Pune`,
      `,,,,`,
      `,,,only a note,`,
    ].join('\n');
    const second = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv2)), actorId: ownerId });
    // 5 data rows (the blank line is ignored): A/B/C stored, D new, E has no name/phone/email.
    expect(second).toMatchObject({ added: 1, updated: 1, unchanged: 2, skipped: 1, failed: 0, leadsCreated: 4 });
    expect(second.rowCount).toBe(5);

    const after = await leadsOf(sheet.id);
    expect(after).toHaveLength(4);
    // CRM edits on lead A survive the sync.
    expect(after[0]).toMatchObject({ id: leads[0].id, status: 'CONTACTED', notes: 'Called - will visit Monday' });
    // The viewer shows the new city for row B; the CRM lead from B keeps what it was created with.
    const rowB = await prisma.leadSheetRow.findFirst({ where: { sheetId: sheet.id, rowIndex: 1 } });
    expect((rowB?.data as Record<string, string>).City).toBe('Panipat');
    expect(after[1].notes).toContain('City: Sonipat');
    expect(after[3].person.firstName).toBe('Deepa');
    expect(after[3].vertical).toBe('ACADEMY');

    // Upstream header rename: City -> Town. Stored rows are re-keyed by position.
    const csv3 = [
      'Name,Phone,Email,Course,Town',
      `Aman Test,9876500001,aman.${stamp}@test.local,IELTS coaching,Rohtak`,
      `Bina Test,,bina.${stamp}@test.local,Study Visa Canada,Panipat`,
      `Chetan Test,+91 98765 00003,chet.${stamp}@test.local,MBBS in Russia,Panipat`,
      `Deepa Test,,deepa.${stamp}@test.local,German A1,Pune`,
      `Esha Test,,esha.${stamp}@test.local,Canada PR,Delhi`,
    ].join('\n');
    const third = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv3)) });
    expect(third).toMatchObject({ added: 1, updated: 0, unchanged: 4, skipped: 0, failed: 0, leadsCreated: 5 });
    expect(third.columns).toEqual(['Name', 'Phone', 'Email', 'Course', 'Town']);
    const storedSheet = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
    expect(storedSheet?.columns).toEqual(['Name', 'Phone', 'Email', 'Course', 'Town']);
    const rowB2 = await prisma.leadSheetRow.findFirst({ where: { sheetId: sheet.id, rowIndex: 1 } });
    expect(rowB2?.data).toMatchObject({ Town: 'Panipat' });
    expect((rowB2?.data as Record<string, string>).City).toBeUndefined();

    // Rows removed from the end of the Google Sheet stay in CRM as leads.
    const csv4 = ['Name,Phone,Email,Course,Town', `Aman Test,9876500001,aman.${stamp}@test.local,IELTS coaching,Rohtak`, `Bina Test,,bina.${stamp}@test.local,Study Visa Canada,Panipat`].join('\n');
    const fourth = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv4)) });
    expect(fourth).toMatchObject({ added: 0, updated: 0, unchanged: 2, rowCount: 2, leadsCreated: 5 });
    expect(await leadsOf(sheet.id)).toHaveLength(5);

    // A Google-side failure is recorded on the sheet, keeps the leads, and clears on the next good sync.
    await expect(syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv('<!doctype html><html></html>', 200, 'text/html')) }))
      .rejects.toBeInstanceOf(LeadSheetError);
    const failedSheet = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
    expect(failedSheet?.lastSyncError).toMatch(/not shared/i);
    expect(failedSheet?.lastSyncedAt).not.toBeNull();
    expect(await leadsOf(sheet.id)).toHaveLength(5);
    const recovered = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv4)) });
    expect(recovered.added).toBe(0);
    expect((await prisma.leadSheet.findUnique({ where: { id: sheet.id } }))?.lastSyncError).toBeNull();
  });

  it('re-reads only the tail of a growing sheet (last stored rows + new ones)', async () => {
    if (!dbAvailable) return;
    const sheet = await makeLinkedSheet('Window');
    const header = 'Name,Email,Course';
    const row = (i: number) => `Row${i} Test,,row${i}.${stamp}@test.local,IELTS coaching`;
    const csv1 = [header, ...Array.from({ length: SYNC_OVERLAP_ROWS + 4 }, (_, i) => row(i))].join('\n');
    const first = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv1)) });
    expect(first).toMatchObject({ added: SYNC_OVERLAP_ROWS + 4, unchanged: 0, leadsCreated: SYNC_OVERLAP_ROWS + 4 });

    // Two more rows arrive at the bottom of the sheet; the first run above only covered rows 0..13.
    const csv2 = [header, ...Array.from({ length: SYNC_OVERLAP_ROWS + 6 }, (_, i) => row(i))].join('\n');
    const second = await syncLeadSheet(sheet.id, { fetchImpl: fakeFetch(() => csv(csv2)) });
    // Rows before the window are not touched: the window starts at row 14 - 10 = 4, so rows 4..13 are unchanged and 14, 15 are new.
    expect(second).toMatchObject({ added: 2, updated: 0, unchanged: SYNC_OVERLAP_ROWS, skipped: 0, failed: 0, leadsCreated: SYNC_OVERLAP_ROWS + 6 });
    expect(second.rowCount).toBe(SYNC_OVERLAP_ROWS + 6);
    expect(await leadsOf(sheet.id)).toHaveLength(SYNC_OVERLAP_ROWS + 6);
  });

  it('refuses to sync a sheet that was uploaded as a file, or one that no longer exists', async () => {
    if (!dbAvailable) return;
    const uploaded = await prisma.leadSheet.create({ data: { name: `GS ${stamp} Upload`, fileName: 'x.xlsx', columns: ['Name'], uploadedById: ownerId } });
    sheetIds.push(uploaded.id);
    await expect(syncLeadSheet(uploaded.id, { fetchImpl: fakeFetch(() => csv('Name\nA')) })).rejects.toThrow(/not linked to a Google Sheet/);
    await expect(syncLeadSheet('00000000-0000-0000-0000-000000000000', { fetchImpl: fakeFetch(() => csv('Name\nA')) })).rejects.toThrow(/no longer exists/);
  });
});

describe('Google Sheet cell colours during sync', () => {
  type ColourRow = { bg?: [number, number, number]; fg?: [number, number, number] };
  const ENV_KEYS = ['GOOGLE_SHEETS_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'] as const;
  const savedEnv: Record<string, string | undefined> = {};

  /** Same fake fetch answers both the CSV export and the Sheets API colour calls. */
  function sheetFetch(opts: { csv: string; rows: ColourRow[]; gridStatus?: number }): typeof fetch {
    const rgb = ([r, g, b]: [number, number, number]) => ({ red: r, green: g, blue: b });
    const toCell = (text: string, colour?: ColourRow) => ({
      formattedValue: text,
      effectiveFormat: {
        backgroundColor: rgb(colour?.bg ?? [1, 1, 1]),
        textFormat: { foregroundColor: rgb(colour?.fg ?? [0, 0, 0]) },
      },
    });
    return (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('https://docs.google.com/')) return csv(opts.csv);
      if (!url.startsWith('https://sheets.googleapis.com/')) return new Response('unexpected host', { status: 500 });
      if (!url.includes('includeGridData')) {
        return new Response(JSON.stringify({ sheets: [{ properties: { sheetId: 0, title: 'Leads' } }] }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      if (opts.gridStatus && opts.gridStatus !== 200) {
        return new Response(JSON.stringify({ error: { message: 'nope' } }), { status: opts.gridStatus, headers: { 'content-type': 'application/json' } });
      }
      const rowData = [
        { values: [toCell('Name'), toCell('Phone'), toCell('Email')] },
        ...opts.rows.map((colour) => ({ values: [toCell('x', colour), toCell('x'), toCell('x')] })),
      ];
      return new Response(JSON.stringify({ sheets: [{ data: [{ startRow: 0, startColumn: 0, rowData }] }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
  }

  beforeAll(() => {
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    for (const k of ENV_KEYS) delete process.env[k];
  });
  afterAll(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('copies cell colours onto rows, refreshes them on change, and never lets a colour failure block values', async () => {
    if (!dbAvailable) return;
    process.env.GOOGLE_SHEETS_API_KEY = 'test-key';
    try {
      const sheet = await makeLinkedSheet('Colours');
      const header = 'Name,Phone,Email';
      const csv1 = [
        header,
        `Aman Test,9876500001,aman.${stamp}@test.local`,
        `Bina Test,,bina.${stamp}@test.local`,
        `Chetan Test,+91 98765 00003,chet.${stamp}@test.local`,
      ].join('\n');

      // Row 0: red background. Row 1: default colours. Row 2: green background + blue text.
      const red: ColourRow = { bg: [1, 0.9, 0.9] };
      const greenBlue: ColourRow = { bg: [0.9, 1, 0.9], fg: [0, 0, 0.8] };
      const first = await syncLeadSheet(sheet.id, {
        fetchImpl: sheetFetch({ csv: csv1, rows: [red, {}, greenBlue] }), actorId: ownerId,
      });
      expect(first).toMatchObject({ added: 3, failed: 0, rowCount: 3, colors: 'ok', colorsUpdated: 2, colorsError: null });

      const formats = async () => (await prisma.leadSheetRow.findMany({ where: { sheetId: sheet.id }, orderBy: { rowIndex: 'asc' }, select: { format: true } })).map((r) => r.format);
      expect(await formats()).toEqual([{ bg: { Name: '#ffe6e6' } }, null, { bg: { Name: '#e6ffe6' }, fg: { Name: '#0000cc' } }]);
      let stored = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
      expect(stored?.colorsSyncedAt).not.toBeNull();
      expect(stored?.colorsError).toBeNull();

      // Same colours again: nothing to rewrite.
      const again = await syncLeadSheet(sheet.id, { fetchImpl: sheetFetch({ csv: csv1, rows: [red, {}, greenBlue] }) });
      expect(again).toMatchObject({ added: 0, updated: 0, unchanged: 3, colors: 'ok', colorsUpdated: 0 });

      // Upstream recolours: row 0 back to default, row 1 red, row 2 keeps green/blue.
      const recoloured = await syncLeadSheet(sheet.id, { fetchImpl: sheetFetch({ csv: csv1, rows: [{}, red, greenBlue] }) });
      expect(recoloured).toMatchObject({ added: 0, unchanged: 3, colors: 'ok', colorsUpdated: 2 });
      expect(await formats()).toEqual([null, { bg: { Name: '#ffe6e6' } }, { bg: { Name: '#e6ffe6' }, fg: { Name: '#0000cc' } }]);
      stored = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
      const coloursAt = stored?.colorsSyncedAt?.getTime();
      expect(coloursAt).toBeTruthy();

      // Google refuses the colour call: new row values still arrive, leads still get created,
      // the error is recorded, and rows keep their last known colours.
      const csv2 = [...csv1.split('\n'), `Deepa Test,,deepa.${stamp}@test.local`].join('\n');
      const refused = await syncLeadSheet(sheet.id, {
        fetchImpl: sheetFetch({ csv: csv2, rows: [{}, red, greenBlue, red], gridStatus: 403 }),
      });
      expect(refused).toMatchObject({ added: 1, failed: 0, rowCount: 4, colors: 'error', colorsUpdated: 0 });
      expect(refused.colorsError).toMatch(/GOOGLE_SHEETS_API_KEY/);
      expect(await leadsOf(sheet.id)).toHaveLength(4);
      expect((await formats()).slice(0, 3)).toEqual([null, { bg: { Name: '#ffe6e6' } }, { bg: { Name: '#e6ffe6' }, fg: { Name: '#0000cc' } }]);
      stored = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
      expect(stored?.colorsError).toMatch(/Google refused/);
      expect(stored?.colorsSyncedAt?.getTime()).toBe(coloursAt);
      expect(stored?.lastSyncedAt).not.toBeNull();

      // No Google credential: sync continues, colours are reported as not configured and the old error is left as it was.
      delete process.env.GOOGLE_SHEETS_API_KEY;
      const unconfigured = await syncLeadSheet(sheet.id, { fetchImpl: sheetFetch({ csv: csv2, rows: [{}, red, greenBlue, red] }) });
      expect(unconfigured).toMatchObject({ added: 0, unchanged: 4, failed: 0, colors: 'not_configured', colorsUpdated: 0 });
      stored = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
      expect(stored?.colorsError).toMatch(/Google refused/);
      expect(stored?.colorsSyncedAt?.getTime()).toBe(coloursAt);
    } finally {
      delete process.env.GOOGLE_SHEETS_API_KEY;
    }
  });

  it('records an error (and keeps values in sync) when the colour rows cannot be lined up with the header', async () => {
    if (!dbAvailable) return;
    process.env.GOOGLE_SHEETS_API_KEY = 'test-key';
    try {
      const sheet = await makeLinkedSheet('Colour mismatch');
      // CSV has 2 data rows but the grid only has 1 → the colour list cannot be matched to stored rows.
      const csvText = `Name,Phone\nAman Mismatch,9876500011\nBina Mismatch,9876500012`;
      const fetchImpl = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('https://docs.google.com/')) return csv(csvText);
        if (!url.includes('includeGridData')) {
          return new Response(JSON.stringify({ sheets: [{ properties: { sheetId: 0, title: 'Leads' } }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ sheets: [{ data: [{ rowData: [
          { values: [{ formattedValue: 'Name' }, { formattedValue: 'Phone' }] },
          { values: [{ formattedValue: 'Aman', effectiveFormat: { backgroundColor: { red: 1, green: 0, blue: 0 } } }, { formattedValue: '1' }] },
        ] }] }] }), { status: 200 });
      }) as unknown as typeof fetch;
      const summary = await syncLeadSheet(sheet.id, { fetchImpl });
      expect(summary).toMatchObject({ added: 2, failed: 0, colors: 'error', colorsUpdated: 0 });
      expect(summary.colorsError).toMatch(/lined up/);
      const rows = await prisma.leadSheetRow.findMany({ where: { sheetId: sheet.id }, select: { format: true } });
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.format === null)).toBe(true);
      const stored = await prisma.leadSheet.findUnique({ where: { id: sheet.id } });
      expect(stored?.colorsSyncedAt).toBeNull();
      expect(stored?.colorsError).toMatch(/lined up/);
    } finally {
      delete process.env.GOOGLE_SHEETS_API_KEY;
    }
  });
});
