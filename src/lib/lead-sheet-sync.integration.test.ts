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
