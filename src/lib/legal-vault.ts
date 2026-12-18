/**
 * Legal & compliance vault — pure helpers.
 *
 * The vault mirrors the owner's Google Drive folder ("Dreamz Power - Admin & HR") into the
 * CRM's private storage. The folder is shared with "Anyone with the link", so reading it
 * needs no Google credentials:
 *   - listing : the public folder page carries the folder's items in `window['_DRIVE_ivd']`
 *   - download: drive.usercontent.google.com/download?id=<id>&export=download
 * (The live network + database work lives in legal-drive.ts.)
 */

export const LEGAL_STATUSES = ['REQUIRED', 'ON_FILE', 'RENEWAL_DUE', 'EXPIRED', 'NOT_APPLICABLE'] as const;
export type LegalStatus = (typeof LEGAL_STATUSES)[number];

export const LEGAL_CATEGORIES = [
  'Authority & representation',
  'Incorporation',
  'Tax & registration',
  'Office & premises',
  'Labour & statutory',
  'Banking',
  'Other',
] as const;

/** Folder shared by the owner. `LEGAL_DRIVE_FOLDER_ID` in the environment overrides it. */
export const DEFAULT_LEGAL_DRIVE_FOLDER_ID = '1XtviUuZIQg0LmPhG3AlIoKa9mxgCGcaU';

/** Accepts a full Drive folder URL or a bare folder id; returns a safe id or null. */
export function parseDriveFolderId(input: string | null | undefined): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const fromUrl = raw.match(/\/folders\/([A-Za-z0-9_-]{10,90})/);
  const id = fromUrl ? fromUrl[1] : raw;
  return /^[A-Za-z0-9_-]{10,90}$/.test(id) ? id : null;
}

export function legalDriveFolderId(): string {
  return parseDriveFolderId(process.env.LEGAL_DRIVE_FOLDER_ID) || DEFAULT_LEGAL_DRIVE_FOLDER_ID;
}

export function driveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${folderId}`;
}

export const GOOGLE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export type DriveItem = {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  sizeBytes: number | null;
  /** Google Drive "modified" time in epoch milliseconds, when the listing provides it. */
  modifiedMs: number | null;
};

/** Decode the handful of escapes Google leaves inside item names (e.g. a literal `\u0026`). */
function cleanName(name: string): string {
  return name
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"');
}

/**
 * Parse a public Drive folder page into listing items.
 * The page embeds the folder listing as a JS string literal (JSON with `\xNN` escapes).
 */
export function decodeDriveFolderHtml(html: string): DriveItem[] {
  const m = html.match(/window\['_DRIVE_ivd'\]\s*=\s*'((?:[^'\\]|\\.)*)'/);
  if (!m) return [];
  let text = m[1].replace(/\\x([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    try {
      data = JSON.parse(text.replace(/\\\\u([0-9a-fA-F]{4})/g, '\\u$1'));
    } catch {
      return [];
    }
  }
  const rows = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : [];
  const out: DriveItem[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const id = row[0];
    const name = row[2];
    const mimeType = row[3];
    if (typeof id !== 'string' || typeof name !== 'string' || typeof mimeType !== 'string') continue;
    if (!/^[A-Za-z0-9_-]{10,90}$/.test(id)) continue;
    const modified = typeof row[10] === 'number' && row[10] > 1e12 ? row[10] : null;
    const size = typeof row[13] === 'number' && row[13] >= 0 ? row[13] : null;
    out.push({ id, name: cleanName(name), mimeType, isFolder: mimeType === GOOGLE_FOLDER_MIME, sizeBytes: size, modifiedMs: modified });
  }
  return out;
}

/** Human title of a Drive folder page (e.g. "Dreamz Power - Admin & HR"), if present. */
export function decodeDriveFolderTitle(html: string): string | null {
  const m = html.match(/<title>([^<]{1,200})<\/title>/);
  if (!m) return null;
  return m[1].replace(/&amp;/g, '&').replace(/\s*-\s*Google Drive\s*$/, '').trim() || null;
}

const GOOGLE_NATIVE_EXPORT: Record<string, { url: (id: string) => string; ext: string; mime: string }> = {
  'application/vnd.google-apps.document': {
    url: (id) => `https://docs.google.com/document/d/${id}/export?format=docx`,
    ext: '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  'application/vnd.google-apps.spreadsheet': {
    url: (id) => `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`,
    ext: '.xlsx',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  'application/vnd.google-apps.presentation': {
    url: (id) => `https://docs.google.com/presentation/d/${id}/export?format=pdf`,
    ext: '.pdf',
    mime: 'application/pdf',
  },
};

/** Where to fetch a shared Drive file from, most reliable first. Native Google Docs are exported. */
export function driveDownloadPlan(item: Pick<DriveItem, 'id' | 'name' | 'mimeType'>): { urls: string[]; fileName: string; mimeType: string } {
  const native = GOOGLE_NATIVE_EXPORT[item.mimeType];
  if (native) {
    const base = item.name.replace(/\.(docx?|xlsx?|pptx?|pdf)$/i, '').slice(0, 120) || 'document';
    return { urls: [native.url(item.id)], fileName: base + native.ext, mimeType: native.mime };
  }
  const fileName = item.name.slice(0, 160) || 'file';
  return {
    urls: [
      `https://drive.usercontent.google.com/download?id=${item.id}&export=download`,
      `https://drive.google.com/uc?export=download&id=${item.id}`,
    ],
    fileName,
    mimeType: item.mimeType || 'application/octet-stream',
  };
}

/** A Drive "can't scan / download anyway" interstitial or a sign-in page arrives as HTML. */
export function looksLikeHtmlBlock(responseContentType: string, firstBytes: Uint8Array): boolean {
  if (!/text\/html/i.test(responseContentType || '')) return false;
  const head = Buffer.from(firstBytes.slice(0, 64)).toString('utf8').trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

export const EXPIRY_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** undefined = leave as is, null/'' = clear the date, 'YYYY-MM-DD' = that day (UTC midnight). */
export function parseExpiryDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (!EXPIRY_DATE_RE.test(value)) throw new Error('BAD_EXPIRY');
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** File fields shown next to a register entry. */
export const LEGAL_FILE_SUMMARY = {
  id: true,
  title: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  source: true,
  folderPath: true,
} as const;

export function formatBytes(n: number | null | undefined): string {
  if (!n || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
