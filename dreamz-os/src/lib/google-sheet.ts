/**
 * Pure helpers for a lead sheet that is linked to a Google Sheet (no network, no DB here).
 *
 * The Super Admin pastes a normal Google Sheets link. We only ever accept links on
 * docs.google.com/sheets.google.com and build the CSV export URL ourselves, so the server never
 * fetches an arbitrary address. The sheet must be shared as "Anyone with the link → Viewer".
 */

export type GoogleSheetRef = {
  spreadsheetId: string;
  /** Worksheet tab id (the number after #gid=). Null when the link did not name a tab. */
  gid: string | null;
};

const SPREADSHEET_ID_RE = /^[A-Za-z0-9_-]{20,}$/;
const ID_IN_PATH_RE = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/;

/**
 * Read a spreadsheet id (and optional tab gid) from a Google Sheets link, or from a bare id.
 * Accepts the usual link shapes:
 *   https://docs.google.com/spreadsheets/d/<id>/edit#gid=123
 *   https://docs.google.com/spreadsheets/d/<id>/edit?gid=123#gid=123
 *   https://docs.google.com/spreadsheets/d/<id>/edit?usp=sharing
 *   https://docs.google.com/spreadsheets/d/<id>/view
 *   https://docs.google.com/spreadsheets/d/<id>/export?format=csv&gid=0
 *   https://docs.google.com/spreadsheets/d/<id>
 * Returns null for anything else (other sites, published "d/e/2PACX" links, random text).
 */
export function parseGoogleSheetUrl(input: string): GoogleSheetRef | null {
  const raw = String(input || '').trim();
  if (!raw) return null;

  // A bare spreadsheet id pasted on its own.
  if (SPREADSHEET_ID_RE.test(raw)) return { spreadsheetId: raw, gid: null };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (host !== 'docs.google.com' && host !== 'sheets.google.com') return null;

  const match = url.pathname.match(ID_IN_PATH_RE);
  if (!match) return null;

  const queryGid = url.searchParams.get('gid');
  const hashGid = (url.hash || '').match(/gid=(\d+)/)?.[1] || null;
  const gid = queryGid && /^\d+$/.test(queryGid) ? queryGid : hashGid;
  return { spreadsheetId: match[1], gid };
}

/** The Google Sheets page to open for a linked sheet (always a docs.google.com address we built). */
export function googleSheetViewUrl(ref: GoogleSheetRef): string {
  const gid = ref.gid && /^\d+$/.test(ref.gid) ? ref.gid : '0';
  return `https://docs.google.com/spreadsheets/d/${ref.spreadsheetId}/edit#gid=${gid}`;
}

/**
 * CSV export address for a worksheet. gviz returns the values currently in the sheet (as CSV,
 * quoted), including formulas' results, and works for any link-shared sheet without an API key.
 */
export function googleSheetCsvUrl(ref: GoogleSheetRef): string {
  const gid = ref.gid && /^\d+$/.test(ref.gid) ? ref.gid : '0';
  return `https://docs.google.com/spreadsheets/d/${ref.spreadsheetId}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`;
}

/** True when every key in both objects has the same string value (order-insensitive). */
export function rowsEqual(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined): boolean {
  const left = a || {};
  const right = b || {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (String(left[key] ?? '') !== String(right[key] ?? '')) return false;
  }
  return true;
}

/**
 * Re-key a stored row after the sheet's header row changed upstream.
 * Values keep their column position (column 1 stays column 1) and columns that were removed are
 * kept under their old header so nothing already stored disappears from the viewer.
 */
export function remapRowToColumns(
  row: Record<string, unknown> | null | undefined,
  oldColumns: string[],
  newColumns: string[],
): Record<string, string> {
  const src = row || {};
  const out: Record<string, string> = {};
  for (let i = 0; i < newColumns.length; i++) {
    const oldKey = oldColumns[i];
    const value = oldKey !== undefined ? src[oldKey] : undefined;
    out[newColumns[i]] = value === undefined || value === null ? '' : String(value);
  }
  for (let i = newColumns.length; i < oldColumns.length; i++) {
    const oldKey = oldColumns[i];
    if (!oldKey || Object.prototype.hasOwnProperty.call(out, oldKey)) continue;
    const value = src[oldKey];
    if (value !== undefined && value !== null && String(value) !== '') out[oldKey] = String(value);
  }
  return out;
}

/** Header labels are considered changed when the ordered list of names differs. */
export function columnsChanged(oldColumns: string[], newColumns: string[]): boolean {
  if (oldColumns.length !== newColumns.length) return true;
  for (let i = 0; i < oldColumns.length; i++) if (oldColumns[i] !== newColumns[i]) return true;
  return false;
}
