/**
 * Dependency-free spreadsheet reader for Lead Sheets.
 *
 * `.xlsx` is a ZIP of XML parts; we only need the central directory, one worksheet,
 * shared strings and the cell-style table (to spot dates), so this reads the ZIP
 * itself with Node's built-in zlib instead of pulling in a spreadsheet library.
 * `.csv` / `.tsv` text files take the plain-text path.
 */
import { inflateRawSync } from 'node:zlib';

export const MAX_SHEET_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_SHEET_ROWS = 2000;
export const MAX_SHEET_COLUMNS = 80;
export const MAX_SHEET_CELL_CHARS = 2000;

const MAX_ZIP_ENTRIES = 400;
const MAX_UNCOMPRESSED_PART = 48 * 1024 * 1024;

export class LeadSheetError extends Error {}

export type ParsedSheet = {
  columns: string[];
  rows: Record<string, string>[];
  /** Leading data rows left out at the caller's request (live-link sync only; absent for uploads). */
  rowOffset?: number;
};

/** Live-linked Google Sheets may grow all year, so they get a larger row/file budget than one-off uploads. */
export const MAX_LINKED_SHEET_ROWS = 20000;
export const MAX_LINKED_SHEET_BYTES = 10 * 1024 * 1024;

export type ParseOptions = {
  /** Overrides the 5 MB upload limit (used for live-linked Google Sheets). */
  maxBytes?: number;
  /** Overrides the 2,000-row upload limit (used for live-linked Google Sheets). */
  maxRows?: number;
  /** Skip this many leading data rows before building the result (the caller already stores them). */
  rowOffset?: number;
};

// ---------------------------------------------------------------------------
// ZIP (read-only, central directory driven)
// ---------------------------------------------------------------------------

type ZipEntry = { name: string; method: number; compressedSize: number; localOffset: number };

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

function readZipEntries(buf: Buffer): Map<string, ZipEntry> {
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new LeadSheetError('The Excel file is damaged (no archive directory found). Re-save it from Excel and try again.');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > MAX_ZIP_ENTRIES) throw new LeadSheetError('The Excel file has too many internal parts.');
  const entries = new Map<string, ZipEntry>();
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_SIG) break;
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { name, method, compressedSize, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractEntry(buf: Buffer, e: ZipEntry): Buffer {
  const lo = e.localOffset;
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== LOCAL_SIG) throw new LeadSheetError('The Excel file is damaged (bad internal entry).');
  const nameLen = buf.readUInt16LE(lo + 26);
  const extraLen = buf.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const data = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return Buffer.from(data);
  if (e.method === 8) {
    try {
      return inflateRawSync(data, { maxOutputLength: MAX_UNCOMPRESSED_PART });
    } catch {
      throw new LeadSheetError('The Excel file could not be unpacked. Re-save it as .xlsx and try again.');
    }
  }
  throw new LeadSheetError('The Excel file uses an unsupported compression method.');
}

// ---------------------------------------------------------------------------
// XML helpers (spreadsheet XML is flat enough for these targeted scans)
// ---------------------------------------------------------------------------

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/_x000D_/g, '');
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? decodeXml(m[1]) : null;
}

/** Concatenate every <t> run inside a fragment (shared string / inline string). */
function textRuns(xml: string): string {
  const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) out += decodeXml(m[1]);
  return out;
}

function parseSharedStrings(xml: string): string[] {
  const list: string[] = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) list.push(m[1] ? textRuns(m[1]) : '');
  return list;
}

/** Column index (0-based) from a cell reference like "AB12". */
function colIndexFromRef(ref: string): number {
  let n = 0;
  let i = 0;
  for (; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  if (i === 0) return -1;
  return n - 1;
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/** Per cellXfs index: true when the style renders a date/time. */
function parseDateStyles(xml: string | null): boolean[] {
  if (!xml) return [];
  const custom = new Map<number, string>();
  const numFmtRe = /<numFmt\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = numFmtRe.exec(xml))) {
    const tag = m[0];
    const id = Number(attr(tag, 'numFmtId'));
    const code = attr(tag, 'formatCode') || '';
    if (Number.isFinite(id)) custom.set(id, code);
  }
  const xfsBlock = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
  if (!xfsBlock) return [];
  const styles: boolean[] = [];
  const xfRe = /<xf\b[^>]*?\/?>/g;
  while ((m = xfRe.exec(xfsBlock[1]))) {
    const id = Number(attr(m[0], 'numFmtId') || '0');
    let isDate = BUILTIN_DATE_FMTS.has(id);
    if (!isDate && custom.has(id)) {
      // Strip literals, [colour]/[locale] tags and escapes, then look for date tokens.
      const code = (custom.get(id) || '').replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
      isDate = /[ymdhs]/i.test(code);
    }
    styles.push(isDate);
  }
  return styles;
}

/** Excel serial date → "YYYY-MM-DD" (or with " HH:MM" when a time part is present). */
function excelSerialToText(serial: number): string {
  if (!Number.isFinite(serial) || serial <= 0 || serial > 2958465) return String(serial);
  const whole = Math.floor(serial);
  const frac = serial - whole;
  const ms = Math.round((whole - 25569) * 86400 * 1000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  const date = iso.slice(0, 10);
  if (frac > 1 / 1440) {
    const mins = Math.round(frac * 1440);
    const hh = String(Math.floor(mins / 60) % 24).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    if (hh !== '00' || mm !== '00') return `${date} ${hh}:${mm}`;
  }
  return date;
}

function formatNumber(raw: string, dateStyle: boolean): string {
  const n = Number(raw);
  if (raw.trim() === '' || Number.isNaN(n)) return raw.trim();
  if (dateStyle) return excelSerialToText(n);
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return n.toFixed(0);
  return String(parseFloat(n.toPrecision(15)));
}

type RawCell = { col: number; value: string };

function parseWorksheet(xml: string, shared: string[], dateStyles: boolean[]): RawCell[][] {
  const rows: RawCell[][] = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm: RegExpExecArray | null;
  let autoRow = 0;
  while ((rm = rowRe.exec(xml))) {
    const rowAttrs = rm[1] || '';
    const rowBody = rm[2] || '';
    const rAttr = Number(attr(rowAttrs, 'r'));
    const rowIdx = Number.isFinite(rAttr) && rAttr > 0 ? rAttr - 1 : autoRow;
    autoRow = rowIdx + 1;
    const cells: RawCell[] = [];
    let autoCol = 0;
    if (rowBody) {
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rowBody))) {
        const cAttrs = cm[1] || '';
        const cBody = cm[2] || '';
        const ref = attr(cAttrs, 'r');
        const col = ref ? colIndexFromRef(ref) : -1;
        const colIdx = col >= 0 ? col : autoCol;
        autoCol = colIdx + 1;
        const t = attr(cAttrs, 't') || 'n';
        const sIdx = Number(attr(cAttrs, 's') || '-1');
        let value = '';
        if (t === 'inlineStr') {
          const isBlock = cBody.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);
          value = isBlock ? textRuns(isBlock[1]) : textRuns(cBody);
        } else {
          const vBlock = cBody.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
          const raw = vBlock ? decodeXml(vBlock[1]).trim() : '';
          if (raw === '') value = '';
          else if (t === 's') value = shared[Number(raw)] ?? '';
          else if (t === 'str') value = raw;
          else if (t === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
          else if (t === 'e') value = '';
          else if (t === 'd') value = raw.slice(0, 16).replace('T', ' ');
          else value = formatNumber(raw, sIdx >= 0 && !!dateStyles[sIdx]);
        }
        cells.push({ col: colIdx, value });
      }
    }
    rows[rowIdx] = cells;
  }
  return rows;
}

function resolveFirstSheetPath(entries: Map<string, ZipEntry>, get: (name: string) => string | null): string {
  const wb = get('xl/workbook.xml');
  if (wb) {
    const sheetTag = wb.match(/<sheet\b[^>]*>/);
    if (sheetTag) {
      const rid = attr(sheetTag[0], 'r:id') || attr(sheetTag[0], 'id');
      const rels = get('xl/_rels/workbook.xml.rels');
      if (rid && rels) {
        const relRe = /<Relationship\b[^>]*>/g;
        let m: RegExpExecArray | null;
        while ((m = relRe.exec(rels))) {
          if (attr(m[0], 'Id') === rid) {
            const target = attr(m[0], 'Target') || '';
            const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
            if (entries.has(path)) return path;
          }
        }
      }
    }
  }
  if (entries.has('xl/worksheets/sheet1.xml')) return 'xl/worksheets/sheet1.xml';
  const first = Array.from(entries.keys()).find((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (first) return first;
  throw new LeadSheetError('The Excel file has no readable worksheet.');
}

function readXlsxPlugin(buf: Buffer): RawCell[][] {
  const entries = readZipEntries(buf);
  const cache = new Map<string, string | null>();
  const get = (name: string): string | null => {
    if (cache.has(name)) return cache.get(name) ?? null;
    const e = entries.get(name);
    let text: string | null = null;
    if (e) {
      try { text = extractEntry(buf, e).toString('utf8'); } catch { text = null; }
    }
    cache.set(name, text);
    return text;
  };
  const sharedXml = get('xl/sharedStrings.xml');
  const shared = sharedXml ? parseSharedStrings(sharedXml) : [];
  const dateStyles = parseDateStyles(get('xl/styles.xml'));
  const sheetPath = resolveFirstSheetPath(entries, get);
  const sheetXml = get(sheetPath);
  if (!sheetXml) throw new LeadSheetError('The Excel file has no readable worksheet.');
  return parseWorksheet(sheetXml, shared, dateStyles);
}

// ---------------------------------------------------------------------------
// CSV / TSV
// ---------------------------------------------------------------------------

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch: string) => {
    let n = 0;
    let inQ = false;
    for (const c of firstLine) {
      if (c === '"') inQ = !inQ;
      else if (!inQ && c === ch) n++;
    }
    return n;
  };
  const options: [string, number][] = [[',', count(',')], ['\t', count('\t')], [';', count(';')]];
  options.sort((a, b) => b[1] - a[1]);
  return options[0][1] > 0 ? options[0][0] : ',';
}

function parseDelimited(text: string): RawCell[][] {
  const delim = detectDelimiter(text);
  const rows: RawCell[][] = [];
  let row: RawCell[] = [];
  let field = '';
  let inQuotes = false;
  let col = 0;
  const pushField = () => { row.push({ col, value: field }); col++; field = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"' && field === '') inQuotes = true;
    else if (c === delim) pushField();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      pushField();
      rows.push(row); row = []; col = 0;
    } else field += c;
  }
  if (field !== '' || row.length > 0) { pushField(); rows.push(row); }
  return rows;
}

// ---------------------------------------------------------------------------
// Grid → named rows
// ---------------------------------------------------------------------------

function cellText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim().slice(0, MAX_SHEET_CELL_CHARS);
}

function isEmptyRow(cells: RawCell[] | undefined): boolean {
  return !cells || cells.every((c) => cellText(c.value) === '');
}

function gridToSheet(rows: RawCell[][], opts: ParseOptions = {}): ParsedSheet {
  const maxRows = opts.maxRows && opts.maxRows > 0 ? opts.maxRows : MAX_SHEET_ROWS;
  // Drop leading/trailing empty rows.
  let start = 0;
  while (start < rows.length && isEmptyRow(rows[start])) start++;
  let end = rows.length - 1;
  while (end >= start && isEmptyRow(rows[end])) end--;
  if (end < start) throw new LeadSheetError('The file has no rows.');

  // Header width counts only columns that actually carry a header label.
  const headerRow = rows[start];
  let width = 0;
  for (const c of headerRow) if (c && cellText(c.value) !== '') width = Math.max(width, c.col + 1);
  if (width === 0) throw new LeadSheetError('The first row is empty — add column headers and try again.');
  if (width > MAX_SHEET_COLUMNS) {
    throw new LeadSheetError(`This sheet has ${width} columns; the limit is ${MAX_SHEET_COLUMNS}. Remove unused columns and try again.`);
  }

  const seen = new Map<string, number>();
  const columns: string[] = [];
  const headerLabels: string[] = [];
  for (let c = 0; c < width; c++) headerLabels.push('');
  for (const c of headerRow) if (c && c.col < width) headerLabels[c.col] = cellText(c.value);
  for (let c = 0; c < width; c++) {
    const base = headerLabels[c] || `Column ${c + 1}`;
    const used = seen.get(base) || 0;
    seen.set(base, used + 1);
    columns.push(used === 0 ? base : `${base} (${used + 1})`);
  }

  const allDataRows = rows.slice(start + 1, end + 1).filter((r) => !isEmptyRow(r));
  if (allDataRows.length === 0) throw new LeadSheetError('The sheet only has a header row — no lead rows were found.');
  const offset = Math.max(0, Math.min(Math.floor(opts.rowOffset || 0), allDataRows.length));
  const dataRows = offset > 0 ? allDataRows.slice(offset) : allDataRows;
  if (allDataRows.length - offset > maxRows) {
    throw new LeadSheetError(opts.maxRows
      ? `This sheet has ${allDataRows.length} rows; the limit is ${maxRows} for a linked Google Sheet. Remove very old rows from the Google Sheet and try again.`
      : `This sheet has ${allDataRows.length} rows; the limit is ${MAX_SHEET_ROWS} per upload. Split it into smaller files.`);
  }

  const result: Record<string, string>[] = [];
  for (const r of dataRows) {
    if (!r) continue;
    const rec: Record<string, string> = {};
    for (const c of r) {
      if (!c || c.col < 0 || c.col >= width) continue;
      rec[columns[c.col]] = cellText(c.value);
    }
    for (const col of columns) if (rec[col] === undefined) rec[col] = '';
    result.push(rec);
  }
  return offset > 0 ? { columns, rows: result, rowOffset: offset } : { columns, rows: result };
}

/**
 * Parse an uploaded .xlsx/.csv/.tsv buffer into named rows.
 * Row 1 (the first non-empty row) supplies the column labels; blank header cells become "Column N".
 */
export function parseSpreadsheet(buffer: Buffer, fileName = '', opts: ParseOptions = {}): ParsedSheet {
  const maxBytes = opts.maxBytes && opts.maxBytes > 0 ? opts.maxBytes : MAX_SHEET_FILE_BYTES;
  if (!buffer || buffer.length === 0) throw new LeadSheetError('The file is empty.');
  if (buffer.length > maxBytes) {
    throw new LeadSheetError(`The file is ${(buffer.length / 1048576).toFixed(1)} MB; the limit is ${maxBytes / 1048576} MB per upload.`);
  }
  const lower = fileName.toLowerCase();
  const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07);
  if (isZip) return gridToSheet(readXlsxPlugin(buffer), opts);
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
    throw new LeadSheetError('This .xlsx file could not be opened. Make sure it is a real Excel workbook (not an old .xls or password-protected file).');
  }
  // Plain text (CSV/TSV). Reject obvious binary (e.g. legacy .xls).
  const sample = buffer.subarray(0, 512);
  if (sample.includes(0)) {
    throw new LeadSheetError('This file type is not supported. Upload an Excel workbook (.xlsx) or a CSV file (.csv).');
  }
  let text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  // Excel's "sep=X" hint line: drop it, the delimiter is sniffed from the header row anyway.
  text = text.replace(/^sep=(.)\r?\n/i, '');
  return gridToSheet(parseDelimited(text), opts);
}
