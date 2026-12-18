import { describe, expect, it } from 'vitest';
import {
  normalizePhone, splitFullName, mapLeadFields, parseMetaEvents, parseGoogleLeadForm, parseGoogleLeadFormJson,
} from './lead-intake';
import { renderMessage, phoneToWhatsAppId } from './whatsapp';
import { deriveQualified } from './ai-call';

describe('lead intake parsers', () => {
  it('normalises Indian phone numbers to 10 digits for dedupe', () => {
    expect(normalizePhone('+91 98765 43210')).toBe('9876543210');
    expect(normalizePhone('09876543210')).toBe('9876543210');
    expect(normalizePhone('919876543210')).toBe('9876543210');
    expect(normalizePhone('98765-43210')).toBe('9876543210');
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('123456')).toBe('123456'); // short/foreign numbers are kept as digits
  });

  it('splits a full name into first and last name', () => {
    expect(splitFullName('Priya Sharma')).toEqual({ firstName: 'Priya', lastName: 'Sharma' });
    expect(splitFullName('Ravi Kumar Yadav')).toEqual({ firstName: 'Ravi', lastName: 'Kumar Yadav' });
    expect(splitFullName('Anita')).toEqual({ firstName: 'Anita' });
    expect(splitFullName('   ')).toEqual({ firstName: '' });
  });

  it('maps Meta-style field names (any case / spacing) to lead fields', () => {
    const m = mapLeadFields({ 'full name': 'Priya Sharma', 'phone_number': '+91 98123 45678', email: 'priya@example.com', CITY: 'Rohtak', 'Course Interested': 'IELTS' });
    expect(m.firstName).toBe('Priya');
    expect(m.lastName).toBe('Sharma');
    expect(m.phone).toBe('9812345678');
    expect(m.email).toBe('priya@example.com');
    expect(m.city).toBe('Rohtak');
    expect(m.extras).toEqual([{ key: 'COURSE_INTERESTED', value: 'IELTS' }]);
  });

  it('maps Google-style column names and falls back to "Lead" when no name is given', () => {
    const m = mapLeadFields({ FIRST_NAME: 'Karan', LAST_NAME: 'Choudhary', PHONE_NUMBER: '9000011111', WORK_EMAIL: 'karan@example.com', INTERESTED_SERVICE: 'MBBS' });
    expect(m).toMatchObject({ firstName: 'Karan', lastName: 'Choudhary', phone: '9000011111', email: 'karan@example.com', service: 'MBBS' });
    const anon = mapLeadFields({ PHONE_NUMBER: '9000022222' });
    expect(anon.firstName).toBe('Lead');
    expect(anon.phone).toBe('9000022222');
  });

  it('extracts Meta leadgen events (with and without field_data)', () => {
    const withFields = parseMetaEvents({
      object: 'page',
      entry: [{ id: 'p1', changes: [
        { field: 'feed', value: { x: 1 } },
        { field: 'leadgen', value: { leadgen_id: '111', form_id: 'F1', ad_id: 'A1', campaign_id: 'C1', field_data: [
          { name: 'full_name', values: ['Meta Lead'] }, { name: 'phone_number', values: ['+91 90000 00001'] }, { name: 'empty', values: [] },
        ] } },
      ] }],
    });
    expect(withFields).toHaveLength(1);
    expect(withFields[0]).toMatchObject({ leadgenId: '111', formId: 'F1', adId: 'A1', campaignId: 'C1' });
    expect(withFields[0].fields).toEqual({ full_name: 'Meta Lead', phone_number: '+91 90000 00001' });

    const idOnly = parseMetaEvents({ entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: '222' } }] }] });
    expect(idOnly).toHaveLength(1);
    expect(idOnly[0]).toMatchObject({ leadgenId: '222', fields: {} });
    expect(parseMetaEvents({ entry: [] })).toEqual([]);
    expect(parseMetaEvents({})).toEqual([]);
  });

  it('parses Google lead form posts (bracketed form fields and JSON arrays)', () => {
    const sp = new URLSearchParams();
    sp.set('google_key', 'k');
    sp.set('lead_id', 'G-1');
    sp.set('campaign_id', 'CMP-9');
    sp.set('user_column_data[0][column_name]', 'FULL_NAME');
    sp.set('user_column_data[0][string_value]', 'Simran Kaur');
    sp.set('user_column_data[1][column_name]', 'PHONE_NUMBER');
    sp.set('user_column_data[1][string_value]', '9000033333');
    sp.set('user_column_data[2][column_name]', 'EMAIL');
    sp.set('user_column_data[2][string_value]', 'simran@example.com');
    const f = parseGoogleLeadForm(sp);
    expect(f).toMatchObject({ leadId: 'G-1', campaignId: 'CMP-9' });
    expect(f!.fields).toEqual({ FULL_NAME: 'Simran Kaur', PHONE_NUMBER: '9000033333', EMAIL: 'simran@example.com' });
    expect(parseGoogleLeadForm(new URLSearchParams('google_key=k'))).toBeNull();

    // JSON form with user_column_data already as an array (both camelCase and snake_case values)
    const j = parseGoogleLeadFormJson({ lead_id: 'G-2', user_column_data: [{ columnName: 'FIRST_NAME', stringValue: 'Arjun' }, { column_name: 'PHONE_NUMBER', string_value: '9000044444' }] });
    expect(j!.fields).toEqual({ FIRST_NAME: 'Arjun', PHONE_NUMBER: '9000044444' });
  });
});

describe('WhatsApp adapter helpers', () => {
  it('builds an international WhatsApp id from a 10-digit Indian number', () => {
    expect(phoneToWhatsAppId('9876543210')).toBe('919876543210');
    expect(phoneToWhatsAppId('+91 98765 43210')).toBe('919876543210');
    expect(phoneToWhatsAppId('09876543210')).toBe('919876543210');
    expect(phoneToWhatsAppId('919876543210')).toBe('919876543210');
  });

  it('fills {name} / {service} in the message and leaves unknown tokens alone', () => {
    expect(renderMessage('Hi {name}, about {service} ({unknown})', { name: 'Priya', service: 'IELTS' })).toBe('Hi Priya, about IELTS ({unknown})');
    expect(renderMessage('Hi {name}', { name: '' })).toBe('Hi {name}');
  });
});

describe('AI qualification logic', () => {
  it('uses the explicit qualified flag first, then the score (>= 60), then a hot intent', () => {
    expect(deriveQualified({ qualified: false, score: 99, intent: 'HIGH' })).toBe(false);
    expect(deriveQualified({ qualified: true, score: 5, intent: 'LOW' })).toBe(true);
    expect(deriveQualified({ score: 60 })).toBe(true);
    expect(deriveQualified({ score: 59, intent: 'HIGH' })).toBe(false);
    expect(deriveQualified({ intent: 'hot' })).toBe(true);
    expect(deriveQualified({ intent: 'just looking' })).toBe(false);
    expect(deriveQualified({})).toBe(false);
  });
});
