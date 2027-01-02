import { describe, it, expect } from 'vitest';
import {
  parseGoogleSheetUrl, googleSheetCsvUrl, googleSheetViewUrl, rowsEqual, remapRowToColumns, columnsChanged,
} from './google-sheet';
import { parseSpreadsheet, LeadSheetError } from './xlsx';

const ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

describe('Google Sheet link parsing', () => {
  it('reads the spreadsheet id and tab gid from the usual link shapes', () => {
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=12345`)).toEqual({ spreadsheetId: ID, gid: '12345' });
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=0#gid=0`)).toEqual({ spreadsheetId: ID, gid: '0' });
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`)).toEqual({ spreadsheetId: ID, gid: null });
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/view`)).toEqual({ spreadsheetId: ID, gid: null });
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}`)).toEqual({ spreadsheetId: ID, gid: null });
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/export?format=csv&gid=7`)).toEqual({ spreadsheetId: ID, gid: '7' });
    expect(parseGoogleSheetUrl(`  https://sheets.google.com/spreadsheets/d/${ID}/edit#gid=3  `)).toEqual({ spreadsheetId: ID, gid: '3' });
    expect(parseGoogleSheetUrl(`http://docs.google.com/spreadsheets/d/${ID}/edit`)).toEqual({ spreadsheetId: ID, gid: null });
  });

  it('accepts a bare spreadsheet id', () => {
    expect(parseGoogleSheetUrl(ID)).toEqual({ spreadsheetId: ID, gid: null });
  });

  it('rejects anything that is not a normal Google Sheets link', () => {
    expect(parseGoogleSheetUrl('')).toBeNull();
    expect(parseGoogleSheetUrl('   ')).toBeNull();
    expect(parseGoogleSheetUrl('https://example.com/spreadsheets/d/' + ID + '/edit')).toBeNull();
    expect(parseGoogleSheetUrl(`https://docs.google.com/spreadsheets/d/e/2PACX-1vPUBLISHED/pubhtml`)).toBeNull();
    expect(parseGoogleSheetUrl('https://docs.google.com/document/d/' + ID + '/edit')).toBeNull();
    expect(parseGoogleSheetUrl('not a link at all')).toBeNull();
    expect(parseGoogleSheetUrl('ftp://docs.google.com/spreadsheets/d/' + ID)).toBeNull();
    expect(parseGoogleSheetUrl('https://docs.google.com/spreadsheets/d/short/edit')).toBeNull();
  });

  it('builds the CSV export URL on docs.google.com and the canonical view URL', () => {
    expect(googleSheetCsvUrl({ spreadsheetId: ID, gid: '42' })).toBe(
      `https://docs.google.com/spreadsheets/d/${ID}/gviz/tq?tqx=out:csv&gid=42`,
    );
    expect(googleSheetCsvUrl({ spreadsheetId: ID, gid: null })).toContain('gid=0');
    expect(googleSheetCsvUrl({ spreadsheetId: ID, gid: 'abc' })).toContain('gid=0');
    expect(googleSheetViewUrl({ spreadsheetId: ID, gid: '42' })).toBe(
      `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=42`,
    );
    expect(googleSheetViewUrl({ spreadsheetId: ID, gid: null })).toBe(
      `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`,
    );
  });
});

describe('sync comparison helpers', () => {
  it('rowsEqual ignores key order and treats missing values as empty', () => {
    expect(rowsEqual({ a: '1', b: '' }, { b: '', a: '1' })).toBe(true);
    expect(rowsEqual({ a: '1' }, { a: '1', b: '' })).toBe(true);
    expect(rowsEqual({ a: '1' }, { a: '2' })).toBe(false);
    expect(rowsEqual({ a: '1' }, { a: '1', b: 'x' })).toBe(false);
    expect(rowsEqual(null, {})).toBe(true);
  });

  it('columnsChanged detects renamed, added, removed and reordered headers', () => {
    expect(columnsChanged(['Name', 'Phone'], ['Name', 'Phone'])).toBe(false);
    expect(columnsChanged(['Name', 'Phone'], ['Phone', 'Name'])).toBe(true);
    expect(columnsChanged(['Name', 'Phone'], ['Name', 'Phone', 'City'])).toBe(true);
    expect(columnsChanged(['Name', 'City'], ['Name', 'Town'])).toBe(true);
    expect(columnsChanged([], ['Name'])).toBe(true);
  });

  it('re-keys stored rows by column position after a header change and keeps removed columns', () => {
    const oldRow = { Name: 'Aman', Phone: '9876500001', City: 'Rohtak', Extra: 'keep me' };
    expect(remapRowToColumns(oldRow, ['Name', 'Phone', 'City', 'Extra'], ['Full Name', 'Mobile', 'Town', 'Note'])).toEqual({
      'Full Name': 'Aman', Mobile: '9876500001', Town: 'Rohtak', Note: 'keep me',
    });
    // A column added at the end is blank; a column dropped upstream keeps its stored value.
    expect(remapRowToColumns(oldRow, ['Name', 'Phone', 'City', 'Extra'], ['Name', 'Phone', 'City'])).toEqual({
      Name: 'Aman', Phone: '9876500001', City: 'Rohtak', Extra: 'keep me',
    });
    expect(remapRowToColumns({ Name: 'Aman' }, ['Name'], ['Name', 'City'])).toEqual({ Name: 'Aman', City: '' });
    expect(remapRowToColumns(null, ['Name'], ['Name'])).toEqual({ Name: '' });
  });
});

describe('parseSpreadsheet options used by linked sheets', () => {
  const csv = 'Name,City\nA,Rohtak\nB,Sonipat\nC,Panipat\nD,Pune\nE,Delhi\n';

  it('returns only rows from rowOffset onward and reports the offset', () => {
    const parsed = parseSpreadsheet(Buffer.from(csv, 'utf8'), 'google-sheet.csv', { rowOffset: 3, maxRows: 2 });
    expect(parsed.columns).toEqual(['Name', 'City']);
    expect(parsed.rows.map((r) => r.Name)).toEqual(['D', 'E']);
    expect(parsed.rowOffset).toBe(3);
    expect(parseSpreadsheet(Buffer.from(csv, 'utf8'), 'google-sheet.csv').rowOffset).toBeUndefined();
  });

  it('counts the whole sheet against maxRows but only the rows that will be processed', () => {
    // The sheet has 5 rows; only 2 are after the offset, so a limit of 2 is fine.
    expect(() => parseSpreadsheet(Buffer.from(csv, 'utf8'), 'google-sheet.csv', { rowOffset: 3, maxRows: 2 })).not.toThrow();
    // Without an offset, 5 rows exceed a limit of 2 — the upload wording stays the same.
    expect(() => parseSpreadsheet(Buffer.from(csv, 'utf8'), 'google-sheet.csv', { maxRows: 2 })).toThrow(/limit is 2 for a linked Google Sheet/);
    expect(() => parseSpreadsheet(Buffer.from(csv, 'utf8'), 'leads.csv')).not.toThrow();
    try {
      parseSpreadsheet(Buffer.from('Name\n' + 'x\n'.repeat(2001), 'utf8'), 'leads.csv');
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(LeadSheetError);
      expect((e as Error).message).toContain('the limit is 2000 per upload');
    }
  });
});
