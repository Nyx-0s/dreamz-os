/**
 * Lead Sheets: turns one spreadsheet row (header → value, all columns kept) into
 * the CRM fields a Lead needs. The raw row is stored untouched in LeadSheetRow.data,
 * so nothing from the spreadsheet is lost even when a column has no CRM equivalent.
 */

export const LEAD_SHEET_SOURCE_NAME = 'Excel Upload';
export const LEAD_SHEET_VERTICALS = ['IMMIGRATION', 'ACADEMY', 'MBBS', 'EDUCATION', 'INFRA', 'FOUNDATION', 'GENERAL'] as const;
/** "AUTO" = detect from the row text, falling back to GENERAL. */
export const LEAD_SHEET_VERTICAL_AUTO = 'AUTO';

export type LeadSheetRowInput = Record<string, string>;

export type MappedLead = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  vertical: string;
  interestedService: string;
  notes: string;
  /** True when the row carries at least a usable name, phone or email. */
  usable: boolean;
};

/** Lowercase and strip everything except letters and digits. */
export function normalizeHeader(header: string): string {
  return String(header || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const PHONE_HEADERS = new Set([
  'phone', 'phoneno', 'phonenumber', 'mobile', 'mobileno', 'mobilenumber', 'contact', 'contactno', 'contactnumber',
  'contactphone', 'phonemobile', 'mobilephone', 'whatsapp', 'whatsappno', 'whatsappnumber', 'cell', 'cellno',
  'cellphone', 'number', 'tel', 'telephone', 'telno', 'mob', 'mobno', 'phon', 'primaryphone', 'alternatephone',
  'alternatemobile', 'secondaryphone', 'phonenumber2', 'contact2',
]);
const EMAIL_HEADERS = new Set(['email', 'emailid', 'emailaddress', 'mail', 'mailid', 'e-mail', 'primaryemail', 'alternateemail']);
const FIRST_NAME_HEADERS = new Set(['firstname', 'fname', 'first', 'givenname', 'namefirst', 'leadfirstname', 'clientfirstname']);
const LAST_NAME_HEADERS = new Set(['lastname', 'lname', 'last', 'surname', 'familyname', 'namelast', 'leadlastname', 'clientlastname']);
const FULL_NAME_HEADERS = new Set([
  'name', 'fullname', 'customername', 'clientname', 'studentname', 'leadname', 'candidatename', 'contactname', 'personname', 'applicantname',
]);
const VERTICAL_HEADERS = new Set(['vertical', 'department', 'dept', 'category', 'businessvertical', 'sector', 'division', 'branch']);
const SERVICE_HEADERS = new Set([
  'interestedservice', 'service', 'services', 'interestedin', 'interest', 'course', 'coursename', 'courseinterested', 'product',
  'requirement', 'query', 'enquiry', 'inquiry', 'program', 'programme', 'destination', 'country', 'visa', 'visatype', 'stream', 'subject',
]);
const CITY_HEADERS = new Set(['city', 'location', 'town', 'district', 'state', 'region']);
const ADDRESS_HEADERS = new Set(['address', 'fulladdress', 'addr', 'street', 'area']);
const NOTES_HEADERS = new Set(['notes', 'note', 'remarks', 'remark', 'comment', 'comments', 'message', 'description', 'details', 'additionalinfo']);

function classifyHeader(header: string): 'phone' | 'email' | 'firstName' | 'lastName' | 'fullName' | 'vertical' | 'service' | 'city' | 'address' | 'notes' | 'other' {
  const n = normalizeHeader(header);
  if (!n) return 'other';
  if (EMAIL_HEADERS.has(n) || n.includes('email') || n.includes('mailid')) return 'email';
  if (PHONE_HEADERS.has(n) || n.includes('phone') || n.includes('mobile') || n.includes('whatsapp')) return 'phone';
  if (LAST_NAME_HEADERS.has(n) || n.includes('lastname') || n.includes('surname')) return 'lastName';
  if (FIRST_NAME_HEADERS.has(n) || n.includes('firstname')) return 'firstName';
  const notAPerson = /father|mother|guardian|company|business|organi[sz]ation|brand|project|hotel|firm/.test(n);
  if (!notAPerson && (FULL_NAME_HEADERS.has(n) || n.includes('fullname') || n.endsWith('name'))) return 'fullName';
  if (VERTICAL_HEADERS.has(n)) return 'vertical';
  if (SERVICE_HEADERS.has(n) || n.includes('service') || n.includes('course') || n.includes('interest')) return 'service';
  if (NOTES_HEADERS.has(n)) return 'notes';
  if (ADDRESS_HEADERS.has(n) || n.includes('address')) return 'address';
  if (CITY_HEADERS.has(n) || n.includes('city') || n.includes('location')) return 'city';
  return 'other';
}

/** Column header chosen for each CRM field (first match wins; caller's column order decides). */
export type ColumnMap = {
  phone?: string; email?: string; firstName?: string; lastName?: string; fullName?: string;
  vertical?: string; service?: string; city?: string; address?: string; notes?: string;
};

export function mapColumns(columns: string[]): ColumnMap {
  const map: ColumnMap = {};
  const taken = new Set<string>();
  const assign = (key: keyof ColumnMap, header: string) => {
    if (map[key] || taken.has(header)) return;
    map[key] = header;
    taken.add(header);
  };
  for (const header of columns) {
    const kind = classifyHeader(header);
    if (kind === 'other') continue;
    assign(kind, header);
  }
  return map;
}

/** "+91 98765-43210" → "+919876543210"; "(01262) 123456" → "01262123456". Returns '' when not usable. */
export function normalizePhone(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const plus = s.startsWith('+') || s.startsWith('00');
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  // "0091..." international dialling prefix → "+91..."
  if (s.startsWith('00') && digits.length >= 10) return '+' + digits.replace(/^00/, '');
  return (plus ? '+' : '') + digits;
}

export function normalizeEmail(raw: string): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s.length > 254) return '';
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : '';
}

const VERTICAL_KEYWORDS: [string, RegExp][] = [
  ['MBBS', /\bmbbs\b|\bmedical\b|\bneet\b|\bdoctor\b|\bnursing\b/],
  ['IMMIGRATION', /\bimmigration\b|\bvisa\b|\bpr\b|\bp\.r\.\b|\bstudy abroad\b|\babroad\b|\bembassy\b|\bresidency\b|\bwork permit\b/],
  // Language courses and test prep belong to the Academy; a visa mentioned in the same row is caught above.
  ['ACADEMY', /\bacademy\b|\bcoaching\b|\bspoken\b|\blanguage\b|\bcefr\b|\bb2\b|\ba1\b|\bbatch\b|\bclasses\b|\btuition\b|\bielts\b|\bpte\b|\bgerman\b|\bfrench\b|\bspanish\b|\bjapanese\b|\benglish\b/],
  ['EDUCATION', /\beducation\b|\bschool\b|\bcollege\b|\badmission\b|\bdegree\b|\bb\.?ed\b|\buniversity\b/],
  ['INFRA', /\binfra\b|\bconstruction\b|\binterior\b|\breal estate\b|\bproperty\b|\bbuilder\b|\barchitect\b/],
  ['FOUNDATION', /\bfoundation\b|\bngo\b|\btrust\b|\bcharity\b|\bsocial work\b/],
];

/** Map a free-text vertical cell to a CRM vertical ('' when unclear). */
export function matchVertical(raw: string): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if ((LEAD_SHEET_VERTICALS as readonly string[]).includes(s)) return s;
  const hit = VERTICAL_KEYWORDS.find(([, re]) => re.test(s.toLowerCase()));
  return hit ? hit[0] : '';
}

/**
 * Vertical for one row: an explicit vertical cell wins; otherwise the uploader's default,
 * or (when default is AUTO) a keyword sniff over the row text, falling back to GENERAL.
 */
export function detectVertical(row: LeadSheetRowInput, columns: ColumnMap, defaultVertical: string): string {
  if (columns.vertical) {
    const explicit = matchVertical(row[columns.vertical] || '');
    if (explicit) return explicit;
  }
  if (defaultVertical && defaultVertical !== LEAD_SHEET_VERTICAL_AUTO) {
    const fixed = matchVertical(defaultVertical);
    if (fixed) return fixed;
  }
  for (const [header, value] of Object.entries(row)) {
    const kind = classifyHeader(header);
    if (kind !== 'service' && kind !== 'notes' && kind !== 'other') continue;
    const hit = VERTICAL_KEYWORDS.find(([, re]) => re.test(String(value || '').toLowerCase()));
    if (hit) return hit[0];
  }
  return 'GENERAL';
}

function splitFullName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export function mapRowToLead(row: LeadSheetRowInput, columns: ColumnMap, opts: { defaultVertical?: string } = {}): MappedLead {
  const get = (h?: string) => (h ? String(row[h] ?? '').trim() : '');

  let firstName = get(columns.firstName);
  let lastName = get(columns.lastName);
  if (!firstName && !lastName) {
    const full = splitFullName(get(columns.fullName));
    firstName = full.firstName;
    lastName = full.lastName;
  }

  const phone = normalizePhone(get(columns.phone));
  const email = normalizeEmail(get(columns.email));
  const vertical = detectVertical(row, columns, opts.defaultVertical || LEAD_SHEET_VERTICAL_AUTO);
  const interestedService = get(columns.service).slice(0, 200);

  // Every column that has no CRM home still travels with the lead as readable notes,
  // so opening the lead in CRM shows the whole spreadsheet row.
  // Headers that land in a Lead field directly. City/address have no Lead column, so they
  // stay in the notes alongside the other extra columns.
  const mappedHeaders = new Set(
    [columns.phone, columns.email, columns.firstName, columns.lastName, columns.fullName, columns.service, columns.vertical, columns.notes].filter(Boolean) as string[],
  );
  const noteLines: string[] = [];
  const notesCell = get(columns.notes);
  if (notesCell) noteLines.push(notesCell);
  for (const [header, value] of Object.entries(row)) {
    if (mappedHeaders.has(header)) continue;
    const v = String(value ?? '').trim();
    if (!v) continue;
    noteLines.push(`${header}: ${v}`);
  }
  const notes = noteLines.join('\n').slice(0, 4000);

  return {
    firstName: firstName.slice(0, 80),
    lastName: lastName.slice(0, 80),
    email,
    phone,
    vertical,
    interestedService,
    notes,
    usable: !!(firstName || lastName || phone || email),
  };
}
