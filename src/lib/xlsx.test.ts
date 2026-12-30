import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { parseSpreadsheet, LeadSheetError, MAX_SHEET_ROWS, MAX_SHEET_COLUMNS } from './xlsx';

/** Minimal ZIP writer for tests (stored or deflated entries, no CRC — the reader doesn't verify it). */
function buildZip(files: Record<string, string | Buffer>, compress = false): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const data = compress ? deflateRawSync(raw) : raw;
    const method = compress ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

function sampleXlsx(compress = true): Buffer {
  const shared = `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="6" uniqueCount="6">
  <si><t>Full Name</t></si>
  <si><t>Phone</t></si>
  <si><r><t>Aarav </t></r><r><t>Sharma</t></r></si>
  <si><t>Email</t></si>
  <si><t>aarav@example.com</t></si>
  <si><t xml:space="preserve">  German B2  </t></si>
</sst>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="dd-mm-yyyy"/></numFmts>
  <cellXfs count="3">
    <xf numFmtId="0"/>
    <xf numFmtId="14"/>
    <xf numFmtId="164"/>
  </cellXfs>
</styleSheet>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
  <row r="1">
    <c r="A1" t="s"><v>0</v></c>
    <c r="B1" t="s"><v>1</v></c>
    <c r="C1" t="s"><v>3</v></c>
    <c r="D1" t="inlineStr"><is><t>Follow up</t></is></c>
    <c r="E1" t="inlineStr"><is><t>Notes &amp; remarks</t></is></c>
  </row>
  <row r="2">
    <c r="A2" t="s"><v>2</v></c>
    <c r="B2"><v>919876543210</v></c>
    <c r="C2" t="s"><v>4</v></c>
    <c r="D2" s="1"><v>45292</v></c>
    <c r="E2" t="s"><v>5</v></c>
  </row>
  <row r="3">
    <c r="C3"><v>1</v></c>
    <c r="B3" t="inlineStr"><is><t>0123456789</t></is></c>
    <c r="D3" s="2"><v>45300</v></c>
  </row>
  <row r="4"/>
</sheetData></worksheet>`;
  return buildZip({
    'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Leads" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/sharedStrings.xml': shared,
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
  }, compress);
}

describe('spreadsheet parser (.xlsx)', () => {
  it('reads headers, shared strings, inline strings, numbers and gaps in row order', () => {
    const sheet = parseSpreadsheet(sampleXlsx(true), 'leads.xlsx');
    expect(sheet.columns).toEqual(['Full Name', 'Phone', 'Email', 'Follow up', 'Notes & remarks']);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows[0]).toEqual({
      'Full Name': 'Aarav Sharma',
      'Phone': '919876543210',
      'Email': 'aarav@example.com',
      'Follow up': '2024-01-01',
      'Notes & remarks': 'German B2',
    });
    // Row 3 skips column A — the missing cell is simply blank, nothing shifts left.
    expect(sheet.rows[1]['Full Name']).toBe('');
    expect(sheet.rows[1]['Phone']).toBe('0123456789');
    expect(sheet.rows[1]['Email']).toBe('1');
    expect(sheet.rows[1]['Follow up']).toBe('2024-01-09');
  });

  it('also reads stored (uncompressed) entries', () => {
    const sheet = parseSpreadsheet(sampleXlsx(false), 'leads.xlsx');
    expect(sheet.rows[0]['Full Name']).toBe('Aarav Sharma');
    expect(sheet.rows[0]['Phone']).toBe('919876543210');
  });

  it('decodes XML entities and ignores empty leading rows', () => {
    const sheet = parseSpreadsheet(buildZip({
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>
        <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Note</t></is></c></row>
        <row r="2"/>
        <row r="3"><c r="A3" t="inlineStr"><is><t>R&amp;D &lt;team&gt; &#8377;5k</t></is></c><c r="B3" t="str"><v>x &quot;quoted&quot;</v></c></row>
      </sheetData></worksheet>`,
    }), 'x.xlsx');
    expect(sheet.columns).toEqual(['Name', 'Note']);
    expect(sheet.rows).toEqual([{ Name: 'R&D <team> ₹5k', Note: 'x "quoted"' }]);
  });

  it('names blank header cells and de-duplicates repeated headers', () => {
    const sheet = parseSpreadsheet(Buffer.from('Name,,Phone,Name\nA,b,123,C\n', 'utf8'), 'leads.csv');
    expect(sheet.columns).toEqual(['Name', 'Column 2', 'Phone', 'Name (2)']);
    expect(sheet.rows[0]['Name (2)']).toBe('C');
  });
});

describe('spreadsheet parser (.csv)', () => {
  it('handles quoted fields, commas and newlines inside cells', () => {
    const csv = 'Name,Phone,Notes\r\n"Doe, John",+91 98765 43210,"Line one\nLine two"\r\n"Say ""hi""",12345,\r\n';
    const sheet = parseSpreadsheet(Buffer.from('\uFEFF' + csv, 'utf8'), 'leads.csv');
    expect(sheet.columns).toEqual(['Name', 'Phone', 'Notes']);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows[0]).toEqual({ Name: 'Doe, John', Phone: '+91 98765 43210', Notes: 'Line one\nLine two' });
    expect(sheet.rows[1]).toEqual({ Name: 'Say "hi"', Phone: '12345', Notes: '' });
  });

  it('sniffs semicolon and tab delimiters', () => {
    const semi = parseSpreadsheet(Buffer.from('Name;City\nAsha;Rohtak\n', 'utf8'), 'a.csv');
    expect(semi.columns).toEqual(['Name', 'City']);
    expect(semi.rows[0]).toEqual({ Name: 'Asha', City: 'Rohtak' });
    const tsv = parseSpreadsheet(Buffer.from('Name\tCity\nAsha\tRohtak\n', 'utf8'), 'a.tsv');
    expect(tsv.columns).toEqual(['Name', 'City']);
    expect(tsv.rows[0].City).toBe('Rohtak');
  });
});

describe('spreadsheet parser limits', () => {
  it('rejects empty files, binary junk and missing data', () => {
    expect(() => parseSpreadsheet(Buffer.alloc(0), 'a.csv')).toThrow(LeadSheetError);
    expect(() => parseSpreadsheet(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00, 0x01]), 'old.xls')).toThrow(/not supported/i);
    expect(() => parseSpreadsheet(Buffer.from('Name,Phone\n'), 'a.csv')).toThrow(/header row/i);
    expect(() => parseSpreadsheet(Buffer.from('Name,Phone\n,\n'), 'a.csv')).toThrow(/header row/i);
    expect(() => parseSpreadsheet(Buffer.from('not a zip'), 'fake.xlsx')).toThrow(LeadSheetError);
  });

  it('enforces the row and column caps', () => {
    const rows = ['Name,Phone'];
    for (let i = 0; i < MAX_SHEET_ROWS + 1; i++) rows.push(`Lead ${i},98765000${String(i).padStart(2, '0')}`);
    expect(() => parseSpreadsheet(Buffer.from(rows.join('\n'), 'utf8'), 'big.csv')).toThrow(/limit is 2000/);

    const cols = Array.from({ length: MAX_SHEET_COLUMNS + 1 }, (_, i) => `C${i}`).join(',');
    expect(() => parseSpreadsheet(Buffer.from(`${cols}\n${'x,'.repeat(MAX_SHEET_COLUMNS)}x\n`, 'utf8'), 'wide.csv')).toThrow(/columns; the limit is 80/);
  });

  it('caps very long cell values', () => {
    const long = 'a'.repeat(5000);
    const sheet = parseSpreadsheet(Buffer.from(`Name,Notes\nAsha,${long}\n`, 'utf8'), 'a.csv');
    expect(sheet.rows[0].Notes.length).toBe(2000);
  });
});
