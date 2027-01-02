/**
 * Cell colours from a linked Google Sheet.
 *
 * Google's CSV export (used for the lead rows) carries values only, so the colours people set in the
 * sheet (e.g. green = fee paid, red = due) are read separately from the Google Sheets API and stored
 * on each LeadSheetRow as `format: { bg: { "<column>": "#rrggbb" }, fg: { "<column>": "#rrggbb" } }`.
 *
 * Credentials (never typed into the app — server environment only):
 *   - GOOGLE_SHEETS_API_KEY (or GOOGLE_API_KEY): a Google API key with the Sheets API enabled, working on
 *     sheets shared as "Anyone with the link → Viewer"; or
 *   - GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET + GOOGLE_REFRESH_TOKEN: the Google OAuth credentials the
 *     Drive storage integration already uses (the refresh token needs a Sheets-readable scope).
 * Without either, colour extraction reports "not configured" and the CSV value sync keeps working.
 */
import type { GoogleSheetRef } from './google-sheet';

type RgbColor = { red?: number | null; green?: number | null; blue?: number | null };
export type CellColors = { bg?: Record<string, string>; fg?: Record<string, string> };

export type GridCell = {
  formattedValue?: string | null;
  effectiveFormat?: {
    backgroundColor?: RgbColor | null;
    backgroundColorStyle?: { rgbColor?: RgbColor | null } | null;
    textFormat?: {
      foregroundColor?: RgbColor | null;
      foregroundColorStyle?: { rgbColor?: RgbColor | null } | null;
    } | null;
  } | null;
};
export type GridData = { startRow?: number; startColumn?: number; rowData?: { values?: (GridCell | null)[] | null }[] | null };

type EnvLike = Record<string, string | undefined>;

const FETCH_TIMEOUT_MS = 25_000;
const UA = 'Mozilla/5.0 (compatible; DreamzOS/1.0; +https://www.dreamzpower.xyz)';

export const COLORS_NOT_CONFIGURED_NOTE =
  'Cell colours are not configured. Add GOOGLE_SHEETS_API_KEY in Vercel (with the Google Sheets API enabled) and press Sync now — the colours from the Google Sheet will then show here.';

/** True when some Google credential that can read a shared sheet's colours is present in the environment. */
export function isSheetColorConfigured(env: EnvLike = process.env): boolean {
  return !!(
    env.GOOGLE_SHEETS_API_KEY || env.GOOGLE_API_KEY ||
    (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN)
  );
}

/** Google returns colours as 0..1 floats; store them as #rrggbb. Missing / unset colour → null. */
export function colorToHex(color?: RgbColor | null): string | null {
  if (!color || typeof color !== 'object') return null;
  if (color.red == null && color.green == null && color.blue == null) return null;
  const channel = (v: number | null | undefined) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(1, Math.max(0, v)) * 255) : 0;
    return n.toString(16).padStart(2, '0');
  };
  return `#${channel(color.red)}${channel(color.green)}${channel(color.blue)}`;
}

function cellText(cell?: GridCell | null): string {
  return String(cell?.formattedValue ?? '').replace(/\r\n?/g, '\n').trim();
}

/** The value parser renames duplicate headers to "Name (2)"; compare against the original label. */
function baseHeader(label: string, index: number): string {
  const stripped = String(label || '').replace(/ \(\d+\)$/, '');
  return stripped || `Column ${index + 1}`;
}

/**
 * Turn the Sheets API grid for one tab into one colour record per data row, in the same order the
 * value parser sees them (header = first non-empty row, then every non-empty row after it).
 * Returns an error string instead when the grid cannot be lined up with the parsed columns, so
 * wrong colours are never attached to the wrong rows.
 */
export function extractGridColors(grid: GridData | null | undefined, columns: string[]): { formats: (CellColors | null)[] } | { error: string } {
  if (!grid) return { error: 'Google returned no colour data for this tab.' };
  const rows = (grid.rowData || []).map((r) => (r?.values || []) as (GridCell | null)[]);
  const isEmpty = (cells: (GridCell | null)[]) => cells.every((c) => cellText(c) === '');

  let start = 0;
  while (start < rows.length && isEmpty(rows[start])) start++;
  if (start >= rows.length) return { formats: [] };

  const startColumn = grid.startColumn || 0;
  const header = rows[start];
  for (let c = 0; c < columns.length; c++) {
    const raw = cellText(header[c - startColumn]) || `Column ${c + 1}`;
    if (raw !== baseHeader(columns[c], c)) {
      return { error: 'The colours in the Google Sheet could not be lined up with the rows (the header row changed, or the sheet has hidden columns). Press Sync now again; if it keeps happening, re-link the sheet.' };
    }
  }

  const formats: (CellColors | null)[] = [];
  for (let r = start + 1; r < rows.length; r++) {
    const cells = rows[r];
    if (isEmpty(cells)) continue;
    const bg: Record<string, string> = {};
    const fg: Record<string, string> = {};
    for (let c = 0; c < columns.length; c++) {
      const fmt = cells[c - startColumn]?.effectiveFormat;
      if (!fmt) continue;
      const bgHex = colorToHex(fmt.backgroundColorStyle?.rgbColor ?? fmt.backgroundColor);
      if (bgHex && bgHex !== '#ffffff') bg[columns[c]] = bgHex;
      const fgHex = colorToHex(fmt.textFormat?.foregroundColorStyle?.rgbColor ?? fmt.textFormat?.foregroundColor);
      if (fgHex && fgHex !== '#000000') fg[columns[c]] = fgHex;
    }
    const hasBg = Object.keys(bg).length > 0;
    const hasFg = Object.keys(fg).length > 0;
    formats.push(hasBg || hasFg ? { ...(hasBg ? { bg } : {}), ...(hasFg ? { fg } : {}) } : null);
  }
  return { formats };
}

/** Stable, comparable shape of a stored colour record (keys sorted, empty maps dropped). */
export function normalizeColors(format: unknown): CellColors | null {
  const f = format as CellColors | null | undefined;
  if (!f || typeof f !== 'object') return null;
  const clean = (map?: Record<string, string>) => {
    if (!map || typeof map !== 'object') return undefined;
    const out: Record<string, string> = {};
    for (const k of Object.keys(map).sort()) if (typeof map[key(map, k)] === 'string') out[k] = map[k];
    return Object.keys(out).length ? out : undefined;
  };
  const bg = clean(f.bg);
  const fg = clean(f.fg);
  if (!bg && !fg) return null;
  return { ...(bg ? { bg } : {}), ...(fg ? { fg } : {}) };
}
function key(map: Record<string, string>, k: string): string { return k; }

export function sameColors(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalizeColors(a)) === JSON.stringify(normalizeColors(b));
}

/** "A".."Z", "AA", "AB" … for the A1 range end column. */
export function columnLetter(n: number): string {
  let x = Math.max(1, Math.floor(n));
  let out = '';
  while (x > 0) {
    const rem = (x - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

export type ColorFetchResult =
  | { status: 'not_configured' }
  | { status: 'ok'; formats: (CellColors | null)[] }
  | { status: 'error'; message: string };

type Auth = { suffix: string; headers: Record<string, string> };

async function resolveAuth(fetchImpl: typeof fetch, env: EnvLike): Promise<Auth | null> {
  const key = env.GOOGLE_SHEETS_API_KEY || env.GOOGLE_API_KEY;
  if (key) return { suffix: `&key=${encodeURIComponent(key)}`, headers: {} };
  const clientId = env.GOOGLE_CLIENT_ID, clientSecret = env.GOOGLE_CLIENT_SECRET, refreshToken = env.GOOGLE_REFRESH_TOKEN;
  if (clientId && clientSecret && refreshToken) {
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    });
    if (!res.ok) throw new Error(`google token refresh failed (${res.status})`);
    const data = (await res.json()) as { access_token?: string };
    if (!data.access_token) throw new Error('google token refresh returned no access token');
    return { suffix: '', headers: { Authorization: `Bearer ${data.access_token}` } };
  }
  return null;
}

function statusMessage(status: number): string {
  if (status === 404) return 'That Google Sheet was not found. Check the link and re-link the sheet.';
  if (status === 401 || status === 403) return 'Google refused the colour request. Check that GOOGLE_SHEETS_API_KEY is valid with the Google Sheets API enabled, and that the sheet is shared as “Anyone with the link → Viewer”.';
  if (status === 429) return 'Google rate-limited the colour request — press Sync now again in a minute.';
  return `Google Sheets answered with an error (${status}) while reading colours.`;
}

/**
 * Read the cell colours of the linked tab. Never throws for expected failures — returns a status so the
 * value sync can carry on; rows keep their last known colours when the read fails.
 */
export async function fetchGoogleSheetColors(
  ref: GoogleSheetRef,
  opts: { columns: string[]; lastRow: number; fetchImpl?: typeof fetch; env?: EnvLike },
): Promise<ColorFetchResult> {
  const fetchImpl = opts.fetchImpl || fetch;
  const env = opts.env || process.env;
  if (!isSheetColorConfigured(env)) return { status: 'not_configured' };

  let auth: Auth | null;
  try {
    auth = await resolveAuth(fetchImpl, env);
  } catch {
    return { status: 'error', message: 'Google sign-in for reading colours failed. Check the GOOGLE_* credentials in Vercel.' };
  }
  if (!auth) return { status: 'not_configured' };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(ref.spreadsheetId)}`;
    const metaUrl = `${base}?fields=${encodeURIComponent('sheets(properties(sheetId,title))')}${auth.suffix}`;
    const metaRes = await fetchImpl(metaUrl, { headers: { ...auth.headers, 'User-Agent': UA }, cache: 'no-store', signal: ctrl.signal });
    if (!metaRes.ok) return { status: 'error', message: statusMessage(metaRes.status) };
    const meta = (await metaRes.json()) as { sheets?: { properties?: { sheetId?: number; title?: string | null } | null }[] };
    const tabs = (meta.sheets || []).map((s) => s.properties).filter((p): p is { sheetId?: number; title?: string | null } => !!p);
    let tab: { sheetId?: number; title?: string | null } | null = null;
    if (ref.gid != null && ref.gid !== '') {
      const gidNum = Number(ref.gid);
      if (Number.isFinite(gidNum)) tab = tabs.find((t) => Number(t.sheetId) === gidNum) || null;
      if (!tab) return { status: 'error', message: 'That tab was not found in the Google Sheet. Open the sheet, click the tab, copy its link again and re-link it.' };
    } else {
      tab = tabs[0] || null;
    }
    if (!tab || !tab.title) return { status: 'error', message: 'The Google Sheet has no readable tab.' };

    // Request the same rows the CSV parse saw (plus a little slack) and only the formatting fields.
    const lastCol = columnLetter(Math.max(1, opts.columns.length + 2));
    const lastRow = Math.max(2, Math.min(20050, Math.floor(opts.lastRow)));
    const range = `'${String(tab.title).replace(/'/g, "''")}'!A1:${lastCol}${lastRow}`;
    const fields = 'sheets(data(startRow,startColumn,rowData(values(formattedValue,effectiveFormat(backgroundColor,backgroundColorStyle,textFormat(foregroundColor,foregroundColorStyle))))))';
    const gridUrl = `${base}?includeGridData=true&ranges=${encodeURIComponent(range)}&fields=${encodeURIComponent(fields)}${auth.suffix}`;
    const gridRes = await fetchImpl(gridUrl, { headers: { ...auth.headers, 'User-Agent': UA }, cache: 'no-store', signal: ctrl.signal });
    if (!gridRes.ok) return { status: 'error', message: statusMessage(gridRes.status) };
    const payload = (await gridRes.json()) as { sheets?: { data?: (GridData | null)[] | null }[] };
    const grid = payload.sheets?.[0]?.data?.[0] || null;
    const extracted = extractGridColors(grid, opts.columns);
    if ('error' in extracted) return { status: 'error', message: extracted.error };
    return { status: 'ok', formats: extracted.formats };
  } catch {
    return { status: 'error', message: 'Could not reach Google Sheets to read cell colours. Press Sync now again in a moment.' };
  } finally {
    clearTimeout(timer);
  }
}
