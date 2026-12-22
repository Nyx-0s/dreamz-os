import { describe, it, expect } from 'vitest';
import {
  DEFAULT_LEGAL_DRIVE_FOLDER_ID,
  decodeDriveFolderHtml,
  decodeDriveFolderTitle,
  driveDownloadPlan,
  formatBytes,
  legalDriveFolderId,
  looksLikeHtmlBlock,
  parseDriveFolderId,
  parseExpiryDate,
} from './legal-vault';

/** Build a folder page the way Google serves it: listing JSON inside a JS string literal with \xNN escapes. */
function folderHtml(items: unknown[], title = 'Dreamz Power - Admin & HR - Google Drive') {
  const json = JSON.stringify([items, null, null]);
  const js = json
    .replace(/&/g, '\\\\u0026') // Google leaves these as a literal \u0026 inside names
    .replace(/"/g, '\\x22')
    .replace(/\[/g, '\\x5b')
    .replace(/\]/g, '\\x5d')
    .replace(/'/g, '\\x27');
  return `<!DOCTYPE html><html><head><title>${title}</title></head><body><script>window['_DRIVE_ivd'] = '${js}';</script></body></html>`;
}

const FOLDER_ID = 'folderAAAAAAAAAAAAAAAAAAAA';
const fileRow = (id: string, name: string, mime = 'application/pdf', size = 12345, modified = 1796010616000) => [
  id, [FOLDER_ID], name, mime, 0, null, 0, 0, 0, 1796031029828, modified, null, null, size,
];
const folderRow = (id: string, name: string) => [id, ['parentAAAAAAAAAAAAAAAAAAAA'], name, 'application/vnd.google-apps.folder', 0, null, 0, 0, 0, 1796030504275, 1796280328080, null, null, null];

describe('legal vault - Google Drive folder page decoding', () => {
  it('reads files and folders from the public folder page', () => {
    const html = folderHtml([
      folderRow(FOLDER_ID, 'Payroll & Attendance'),
      fileRow('fileAAAAAAAAAAAAAAAAAAAAAA', "Power of Attorney (signed).pdf", 'application/pdf', 54321, 1796280328080),
    ]);
    const items = decodeDriveFolderHtml(html);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ id: FOLDER_ID, name: 'Payroll & Attendance', isFolder: true, sizeBytes: null });
    expect(items[1]).toMatchObject({ id: 'fileAAAAAAAAAAAAAAAAAAAAAA', name: 'Power of Attorney (signed).pdf', isFolder: false, sizeBytes: 54321 });
    expect(items[1].modifiedMs).toBe(1796280328080);
  });

  it('unescapes the literal \\u0026 Google leaves in names', () => {
    const items = decodeDriveFolderHtml(folderHtml([fileRow('fileAAAAAAAAAAAAAAAAAAAAAA', 'Policies & Handbooks.pdf')]));
    expect(items[0].name).toBe('Policies & Handbooks.pdf');
  });

  it('ignores rows with unsafe ids and pages without a listing', () => {
    const items = decodeDriveFolderHtml(folderHtml([fileRow('../../etc/passwd', 'evil.pdf'), fileRow('okid12345678901234567890', 'ok.pdf')]));
    expect(items.map((i) => i.name)).toEqual(['ok.pdf']);
    expect(decodeDriveFolderHtml('<html><body>Sign in</body></html>')).toEqual([]);
    expect(decodeDriveFolderHtml("window['_DRIVE_ivd'] = 'not json';")).toEqual([]);
  });

  it('reads the folder title', () => {
    expect(decodeDriveFolderTitle(folderHtml([]))).toBe('Dreamz Power - Admin & HR');
    expect(decodeDriveFolderTitle('<title>Some &amp; Co - Google Drive</title>')).toBe('Some & Co');
    expect(decodeDriveFolderTitle('<html></html>')).toBeNull();
  });
});

describe('legal vault - folder id handling', () => {
  it('accepts a folder link or a bare id and rejects anything else', () => {
    expect(parseDriveFolderId('https://drive.google.com/drive/folders/1XtviUuZIQg0LmPhG3AlIoKa9mxgCGcaU?usp=sharing')).toBe(DEFAULT_LEGAL_DRIVE_FOLDER_ID);
    expect(parseDriveFolderId(DEFAULT_LEGAL_DRIVE_FOLDER_ID)).toBe(DEFAULT_LEGAL_DRIVE_FOLDER_ID);
    expect(parseDriveFolderId('short')).toBeNull();
    expect(parseDriveFolderId('https://evil.example/folders/1XtviUuZIQg0LmPhG3AlIoKa9mxgCGcaU')).toBe(DEFAULT_LEGAL_DRIVE_FOLDER_ID); // only the id is ever used
    expect(parseDriveFolderId('../../etc/passwd')).toBeNull();
    expect(parseDriveFolderId('')).toBeNull();
    expect(parseDriveFolderId(undefined)).toBeNull();
  });

  it('uses LEGAL_DRIVE_FOLDER_ID when set, otherwise the owner folder', () => {
    const before = process.env.LEGAL_DRIVE_FOLDER_ID;
    try {
      delete process.env.LEGAL_DRIVE_FOLDER_ID;
      expect(legalDriveFolderId()).toBe(DEFAULT_LEGAL_DRIVE_FOLDER_ID);
      process.env.LEGAL_DRIVE_FOLDER_ID = 'https://drive.google.com/drive/folders/anotherFolderID1234567890';
      expect(legalDriveFolderId()).toBe('anotherFolderID1234567890');
      process.env.LEGAL_DRIVE_FOLDER_ID = 'garbage';
      expect(legalDriveFolderId()).toBe(DEFAULT_LEGAL_DRIVE_FOLDER_ID);
    } finally {
      if (before === undefined) delete process.env.LEGAL_DRIVE_FOLDER_ID;
      else process.env.LEGAL_DRIVE_FOLDER_ID = before;
    }
  });
});

describe('legal vault - downloads', () => {
  it('exports native Google Docs/Sheets as Office files', () => {
    const doc = driveDownloadPlan({ id: 'docAAAAAAAAAAAAAAAAAAAAAAA', name: 'Board Resolution', mimeType: 'application/vnd.google-apps.document' });
    expect(doc.fileName).toBe('Board Resolution.docx');
    expect(doc.urls).toEqual(['https://docs.google.com/document/d/docAAAAAAAAAAAAAAAAAAAAAAA/export?format=docx']);
    const sheet = driveDownloadPlan({ id: 'sheetAAAAAAAAAAAAAAAAAAAAA', name: 'Register.xlsx', mimeType: 'application/vnd.google-apps.spreadsheet' });
    expect(sheet.fileName).toBe('Register.xlsx');
    expect(sheet.urls[0]).toContain('/spreadsheets/d/sheetAAAAAAAAAAAAAAAAAAAAA/export?format=xlsx');
  });

  it('downloads uploaded PDFs from the direct link first', () => {
    const pdf = driveDownloadPlan({ id: 'fileAAAAAAAAAAAAAAAAAAAAAA', name: 'POA.pdf', mimeType: 'application/pdf' });
    expect(pdf.fileName).toBe('POA.pdf');
    expect(pdf.mimeType).toBe('application/pdf');
    expect(pdf.urls[0]).toBe('https://drive.usercontent.google.com/download?id=fileAAAAAAAAAAAAAAAAAAAAAA&export=download');
    expect(pdf.urls[1]).toContain('uc?export=download');
  });

  it('detects an HTML interstitial instead of a file', () => {
    const page = new TextEncoder().encode('  <!DOCTYPE html><html>');
    expect(looksLikeHtmlBlock('text/html; charset=utf-8', page)).toBe(true);
    const signed = new TextEncoder().encode('%PDF-1.7');
    expect(looksLikeHtmlBlock('application/pdf', signed)).toBe(false);
    expect(looksLikeHtmlBlock('text/html', signed)).toBe(false);
  });
});

describe('legal vault - register helpers', () => {
  it('parses expiry dates: undefined keeps, null clears, YYYY-MM-DD sets UTC midnight', () => {
    expect(parseExpiryDate(undefined)).toBeUndefined();
    expect(parseExpiryDate(null)).toBeNull();
    expect(parseExpiryDate('') ).toBeNull();
    expect(parseExpiryDate('2027-03-31')?.toISOString()).toBe('2027-03-31T00:00:00.000Z');
    expect(() => parseExpiryDate('31/03/2027')).toThrow();
  });

  it('formats sizes for the file list', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(38887)).toBe('38 KB');
    expect(formatBytes(2_400_000)).toBe('2.3 MB');
  });
});
