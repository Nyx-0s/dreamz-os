import { describe, it, expect } from 'vitest';
import {
  normalizeHeader, mapColumns, normalizePhone, normalizeEmail, matchVertical, detectVertical, mapRowToLead,
  LEAD_SHEET_VERTICAL_AUTO,
} from './lead-sheets';
import { parseSpreadsheet } from './xlsx';

describe('lead sheet header mapping', () => {
  it('normalises headers', () => {
    expect(normalizeHeader('Phone Number')).toBe('phonenumber');
    expect(normalizeHeader('E-mail ID')).toBe('emailid');
    expect(normalizeHeader('  Full_Name ')).toBe('fullname');
  });

  it('picks the CRM columns from a typical lead export', () => {
    const map = mapColumns(['S.No', 'Full Name', 'Mobile No', 'Email ID', 'City', 'Interested Service', 'Remarks', 'Lead Source', 'Follow Up Date']);
    expect(map.fullName).toBe('Full Name');
    expect(map.phone).toBe('Mobile No');
    expect(map.email).toBe('Email ID');
    expect(map.city).toBe('City');
    expect(map.service).toBe('Interested Service');
    expect(map.notes).toBe('Remarks');
    expect(map.firstName).toBeUndefined();
  });

  it('prefers explicit first / last name columns and does not treat relatives as the lead name', () => {
    const map = mapColumns(['Father Name', 'First Name', 'Last Name', 'Contact Number']);
    expect(map.fullName).toBeUndefined();
    expect(map.firstName).toBe('First Name');
    expect(map.lastName).toBe('Last Name');
    expect(map.phone).toBe('Contact Number');
  });
});

describe('lead sheet normalisation', () => {
  it('cleans phone numbers and rejects unusable ones', () => {
    expect(normalizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhone('(01262) 123456')).toBe('01262123456');
    expect(normalizePhone('0091 98765 43210')).toBe('+919876543210');
    expect(normalizePhone('98765')).toBe('');
    expect(normalizePhone('not a phone')).toBe('');
    expect(normalizePhone('')).toBe('');
  });

  it('cleans emails', () => {
    expect(normalizeEmail('  Asha.K@Example.COM ')).toBe('asha.k@example.com');
    expect(normalizeEmail('not-an-email')).toBe('');
    expect(normalizeEmail('a@b')).toBe('');
  });

  it('matches verticals from explicit values and keywords', () => {
    expect(matchVertical('mbbs')).toBe('MBBS');
    expect(matchVertical('Study Visa')).toBe('IMMIGRATION');
    expect(matchVertical('German B2 batch')).toBe('ACADEMY');
    expect(matchVertical('Foundation')).toBe('FOUNDATION');
    expect(matchVertical('something else')).toBe('');
  });

  it('uses an explicit vertical cell first, then the uploader default, then AUTO detection', () => {
    const cols = mapColumns(['Full Name', 'Vertical', 'Interested Service']);
    expect(detectVertical({ 'Vertical': 'INFRA', 'Interested Service': 'IELTS' }, cols, 'ACADEMY')).toBe('INFRA');
    expect(detectVertical({ 'Vertical': '', 'Interested Service': 'IELTS coaching' }, cols, 'EDUCATION')).toBe('EDUCATION');
    expect(detectVertical({ 'Vertical': '', 'Interested Service': 'IELTS coaching' }, cols, LEAD_SHEET_VERTICAL_AUTO)).toBe('ACADEMY');
    expect(detectVertical({ 'Vertical': '', 'Interested Service': 'General enquiry' }, cols, LEAD_SHEET_VERTICAL_AUTO)).toBe('GENERAL');
    expect(detectVertical({ 'Vertical': '', 'Interested Service': '' }, cols, '')).toBe('GENERAL');
  });
});

describe('lead sheet row → CRM lead', () => {
  it('splits a full name, keeps extra columns in notes and keeps the original row intact', () => {
    const parsed = parseSpreadsheet(Buffer.from(
      'Name,Phone,Email,Interested Service,City,Lead Source,Follow Up\n' +
      'Aarav Kumar Sharma,+91 98765 43210,AARAV@Example.com,Study Visa in Germany,Rohtak,Instagram,2026-02-01\n', 'utf8'), 'leads.csv');
    const columns = mapColumns(parsed.columns);
    const lead = mapRowToLead(parsed.rows[0], columns, { defaultVertical: LEAD_SHEET_VERTICAL_AUTO });
    expect(lead.firstName).toBe('Aarav');
    expect(lead.lastName).toBe('Kumar Sharma');
    expect(lead.phone).toBe('+919876543210');
    expect(lead.email).toBe('aarav@example.com');
    expect(lead.vertical).toBe('IMMIGRATION');
    expect(lead.interestedService).toBe('Study Visa in Germany');
    expect(lead.notes).toContain('Lead Source: Instagram');
    expect(lead.notes).toContain('City: Rohtak');
    expect(lead.notes).not.toContain('Study Visa in Germany');
    expect(lead.usable).toBe(true);
    // The stored row still has every column exactly as uploaded.
    expect(parsed.rows[0]).toEqual({
      'Name': 'Aarav Kumar Sharma', 'Phone': '+91 98765 43210', 'Email': 'AARAV@Example.com',
      'Interested Service': 'Study Visa in Germany', 'City': 'Rohtak', 'Lead Source': 'Instagram', 'Follow Up': '2026-02-01',
    });
  });

  it('falls back to the name column and flags rows with nothing usable', () => {
    const columns = mapColumns(['Name', 'Phone', 'Course']);
    const lead = mapRowToLead({ Name: 'Meera', Phone: '', Course: 'MBBS in Russia' }, columns, { defaultVertical: 'AUTO' });
    expect(lead.firstName).toBe('Meera');
    expect(lead.lastName).toBe('');
    expect(lead.vertical).toBe('MBBS');
    const empty = mapRowToLead({ Name: '', Phone: 'abc', Course: '' }, columns, { defaultVertical: 'GENERAL' });
    expect(empty.usable).toBe(false);
  });

  it('uses the uploader default vertical when the sheet has no vertical signal', () => {
    const columns = mapColumns(['Name', 'Phone']);
    const lead = mapRowToLead({ Name: 'Ravi', Phone: '9876543210' }, columns, { defaultVertical: 'ACADEMY' });
    expect(lead.vertical).toBe('ACADEMY');
  });
});
