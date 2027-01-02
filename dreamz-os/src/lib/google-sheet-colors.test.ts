import { describe, it, expect } from 'vitest';
import {
  colorToHex, columnLetter, extractGridColors, normalizeColors, sameColors,
  isSheetColorConfigured, fetchGoogleSheetColors, COLORS_NOT_CONFIGURED_NOTE,
  type GridCell, type GridData,
} from './google-sheet-colors';

const rgb = (r: number, g: number, b: number) => ({ red: r, green: g, blue: b });
function cell(text: string, bg?: { red: number; green: number; blue: number }, fg?: { red: number; green: number; blue: number }): GridCell {
  return {
    formattedValue: text,
    effectiveFormat: {
      backgroundColor: bg ?? rgb(1, 1, 1),
      textFormat: { foregroundColor: fg ?? rgb(0, 0, 0) },
    },
  };
}
function grid(rows: (GridCell | null)[][], extra: Partial<GridData> = {}): GridData {
  return { rowData: rows.map((values) => ({ values })), ...extra };
}

describe('colorToHex', () => {
  it('turns Google 0..1 colours into #rrggbb', () => {
    expect(colorToHex(rgb(1, 0, 0))).toBe('#ff0000');
    expect(colorToHex(rgb(0, 1, 0))).toBe('#00ff00');
    expect(colorToHex(rgb(0.5, 0.25, 1))).toBe('#8040ff');
    expect(colorToHex(rgb(1, 1, 1))).toBe('#ffffff');
  });

  it('returns null for missing colours and clamps out-of-range values', () => {
    expect(colorToHex(null)).toBeNull();
    expect(colorToHex(undefined)).toBeNull();
    expect(colorToHex({})).toBeNull();
    expect(colorToHex(rgb(2, -1, 0.5))).toBe('#ff0080');
  });
});

describe('columnLetter', () => {
  it('maps column numbers to A1 letters', () => {
    expect(columnLetter(1)).toBe('A');
    expect(columnLetter(26)).toBe('Z');
    expect(columnLetter(27)).toBe('AA');
    expect(columnLetter(52)).toBe('AZ');
    expect(columnLetter(53)).toBe('BA');
    expect(columnLetter(702)).toBe('ZZ');
    expect(columnLetter(703)).toBe('AAA');
  });
});

describe('extractGridColors', () => {
  const columns = ['Name', 'Phone', 'Fee'];

  it('collects non-default background and font colours per data row', () => {
    const g = grid([
      [cell('Name'), cell('Phone'), cell('Fee')],
      [cell('Aman', rgb(0.8, 0.95, 0.8)), cell('98765'), cell('Paid')],
      [cell('Bina'), cell('98766'), cell('Due', rgb(1, 0.8, 0.8), rgb(0.7, 0, 0))],
      [cell('Chetan'), cell('98767'), cell('Paid')],
    ]);
    const out = extractGridColors(g, columns);
    expect('formats' in out && out.formats).toHaveLength(3);
    if (!('formats' in out)) return;
    // White background and black text are the sheet defaults and are not stored.
    expect(out.formats[0]).toEqual({ bg: { Name: '#ccf2cc' } });
    expect(out.formats[1]).toEqual({ bg: { Fee: '#ffcccc' }, fg: { Fee: '#b30000' } });
    expect(out.formats[2]).toBeNull();
  });

  it('skips fully empty rows and leading empty rows', () => {
    const g = grid([
      [null, null, null],
      [cell('Name'), cell('Phone'), cell('Fee')],
      [cell('Aman', rgb(1, 1, 0.6))],
      [cell('  '), cell(''), null],
      [cell('Bina')],
    ]);
    const out = extractGridColors(g, columns);
    if (!('formats' in out)) throw new Error(out.error);
    expect(out.formats).toHaveLength(2);
    expect(out.formats[0]).toEqual({ bg: { Name: '#ffff99' } });
    expect(out.formats[1]).toBeNull();
  });

  it('handles duplicate headers renamed by the value parser ("Name (2)")', () => {
    const cols = ['Name', 'Phone', 'Name (2)'];
    const g = grid([
      [cell('Name'), cell('Phone'), cell('Name')],
      [cell('A', rgb(1, 0.9, 0.9)), cell('1'), cell('B', rgb(0.9, 0.9, 1))],
    ]);
    const out = extractGridColors(g, cols);
    if (!('formats' in out)) throw new Error(out.error);
    expect(out.formats[0]).toEqual({ bg: { Name: '#ffe6e6', 'Name (2)': '#e6e6ff' } });
  });

  it('aligns by the grid start column and ignores extra trailing columns on the right', () => {
    const g = grid(
      [
        [cell('Name'), cell('Phone'), cell('Fee'), cell('Extra')],
        [cell('Aman', rgb(1, 0.9, 0.9)), cell('1'), cell('2', rgb(0.9, 1, 0.9))],
      ],
      { startColumn: 0 },
    );
    const out = extractGridColors(g, columns);
    if (!('formats' in out)) throw new Error(out.error);
    expect(out.formats[0]).toEqual({ bg: { Name: '#ffe6e6', Fee: '#e6ffe6' } });
  });

  it('refuses to guess when the header row no longer matches the stored columns', () => {
    const g = grid([
      [cell('Name'), cell('Phone'), cell('Town')],
      [cell('Aman', rgb(1, 0, 0)), cell('1'), cell('2')],
    ]);
    const out = extractGridColors(g, columns);
    expect('error' in out && out.error).toMatch(/could not be lined up/);
  });

  it('reads backgroundColorStyle / foregroundColorStyle when Google sends theme colours', () => {
    const g: GridData = {
      rowData: [
        { values: [{ formattedValue: 'Name' }, { formattedValue: 'Phone' }, { formattedValue: 'Fee' }] },
        {
          values: [
            {
              formattedValue: 'Aman',
              effectiveFormat: {
                backgroundColorStyle: { rgbColor: rgb(0.8, 0.9, 1) },
                textFormat: { foregroundColorStyle: { rgbColor: rgb(0, 0, 0.6) } },
              },
            },
            { formattedValue: '1' }, { formattedValue: '2' },
          ],
        },
      ],
    };
    const out = extractGridColors(g, columns);
    if (!('formats' in out)) throw new Error(out.error);
    expect(out.formats[0]).toEqual({ bg: { Name: '#cce6ff' }, fg: { Name: '#000099' } });
  });

  it('returns no rows for an empty grid, and an error when Google sends no grid at all', () => {
    expect(extractGridColors(grid([]), columns)).toEqual({ formats: [] });
    expect('error' in extractGridColors(null, columns)).toBe(true);
  });
});

describe('normalizeColors / sameColors', () => {
  it('treats key order and empty maps as equal', () => {
    expect(normalizeColors({ fg: {}, bg: {} })).toBeNull();
    expect(normalizeColors(null)).toBeNull();
    expect(normalizeColors('oops')).toBeNull();
    expect(sameColors({ bg: { A: '#ff0000', B: '#00ff00' } }, { bg: { B: '#00ff00', A: '#ff0000' } })).toBe(true);
    expect(sameColors({ bg: { A: '#ff0000' } }, { bg: { A: '#ff0000' } })).toBe(true);
    expect(sameColors({ bg: { A: '#ff0000' } }, { bg: { A: '#00ff00' } })).toBe(false);
    expect(sameColors({ bg: { A: '#ff0000' } }, null)).toBe(false);
    expect(sameColors(null, undefined)).toBe(true);
  });
});

describe('isSheetColorConfigured', () => {
  it('is true with an API key or with the Google OAuth triple only', () => {
    expect(isSheetColorConfigured({})).toBe(false);
    expect(isSheetColorConfigured({ GOOGLE_SHEETS_API_KEY: 'k' })).toBe(true);
    expect(isSheetColorConfigured({ GOOGLE_API_KEY: 'k' })).toBe(true);
    expect(isSheetColorConfigured({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' })).toBe(false);
    expect(isSheetColorConfigured({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_REFRESH_TOKEN: 'c' })).toBe(true);
  });
});

describe('fetchGoogleSheetColors', () => {
  const ref = { spreadsheetId: '1AbCdEfGhIjKlMnOpQrStUvWxYz012345', gid: '0' };
  const env = { GOOGLE_SHEETS_API_KEY: 'test-key' };
  const meta = { sheets: [{ properties: { sheetId: 0, title: 'Leads' } }, { properties: { sheetId: 7, title: 'Other' } }] };
  const gridPayload = {
    sheets: [{
      data: [{
        startRow: 0, startColumn: 0,
        rowData: [
          { values: [{ formattedValue: 'Name' }, { formattedValue: 'Phone' }] },
          { values: [{ formattedValue: 'Aman', effectiveFormat: { backgroundColor: rgb(1, 0.9, 0.9) } }, { formattedValue: '1' }] },
        ],
      }],
    }],
  };

  function route(urls: string[], gridStatus = 200): typeof fetch {
    return (async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('includeGridData')) {
        return new Response(JSON.stringify(gridStatus === 200 ? gridPayload : { error: { message: 'no' } }), { status: gridStatus, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify(meta), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
  }

  it('reports not_configured without calling Google when no credential is present', async () => {
    const urls: string[] = [];
    const res = await fetchGoogleSheetColors(ref, { columns: ['Name', 'Phone'], lastRow: 10, fetchImpl: route(urls), env: {} });
    expect(res).toEqual({ status: 'not_configured' });
    expect(urls).toHaveLength(0);
    expect(COLORS_NOT_CONFIGURED_NOTE).toMatch(/not configured/i);
  });

  it('reads the tab, requests only a bounded A1 range and returns row colours', async () => {
    const urls: string[] = [];
    const res = await fetchGoogleSheetColors(ref, { columns: ['Name', 'Phone'], lastRow: 10, fetchImpl: route(urls), env });
    expect(res).toEqual({ status: 'ok', formats: [{ bg: { Name: '#ffe6e6' } }] });
    expect(urls).toHaveLength(2);
    expect(decodeURIComponent(urls[0])).toContain('fields=sheets(properties(sheetId,title))');
    expect(urls[0]).toContain('key=test-key');
    expect(urls[1]).toContain('includeGridData=true');
    expect(decodeURIComponent(urls[1])).toContain("'Leads'!A1:D10");
    expect(decodeURIComponent(urls[1])).toContain('effectiveFormat(backgroundColor,backgroundColorStyle,textFormat(foregroundColor,foregroundColorStyle))');
    // The API key never goes anywhere except Google's own API host.
    for (const u of urls) expect(new URL(u).hostname).toBe('sheets.googleapis.com');
  });

  it('exchanges the OAuth refresh token when no API key is set', async () => {
    const urls: string[] = [];
    const auth: string[] = [];
    const base = route(urls);
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-123' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      auth.push(String((init?.headers as Record<string, string>)?.Authorization || ''));
      return base(input, init);
    }) as unknown as typeof fetch;
    const res = await fetchGoogleSheetColors(ref, {
      columns: ['Name', 'Phone'], lastRow: 10, fetchImpl,
      env: { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec', GOOGLE_REFRESH_TOKEN: 'ref' },
    });
    expect(res.status).toBe('ok');
    expect(auth).toEqual(['Bearer tok-123', 'Bearer tok-123']);
    expect(urls.join(' ')).not.toContain('key=');
  });

  it('turns Google refusals into a plain-language error', async () => {
    const urls: string[] = [];
    const res = await fetchGoogleSheetColors(ref, { columns: ['Name', 'Phone'], lastRow: 10, fetchImpl: route(urls, 403), env });
    expect(res.status).toBe('error');
    if (res.status === 'error') expect(res.message).toMatch(/GOOGLE_SHEETS_API_KEY/);
  });

  it('reports a missing tab instead of reading the wrong one', async () => {
    const urls: string[] = [];
    const res = await fetchGoogleSheetColors({ ...ref, gid: '99' }, { columns: ['Name', 'Phone'], lastRow: 10, fetchImpl: route(urls), env });
    expect(res.status).toBe('error');
    if (res.status === 'error') expect(res.message).toMatch(/tab was not found/i);
    expect(urls).toHaveLength(1);
  });
});
