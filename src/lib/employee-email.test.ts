import { describe, it, expect } from 'vitest';
import {
  EMPLOYEE_EMAIL_DOMAIN,
  nameToEmailLocalPart,
  employeeEmailFromName,
  uniqueEmployeeEmail,
  isNameBasedEmployeeEmail,
} from './employee-email';

describe('employee email policy — firstname.lastname@dreams.local', () => {
  it('uses the person\'s own name, never a role mailbox', () => {
    expect(employeeEmailFromName('Priya Sharma')).toBe('priya.sharma@dreams.local');
    expect(employeeEmailFromName('Rakesh Sharma')).toBe('rakesh.sharma@dreams.local');
    expect(EMPLOYEE_EMAIL_DOMAIN).toBe('dreams.local');
  });

  it('lowercases, trims and collapses extra separators', () => {
    expect(nameToEmailLocalPart('  PRIYA   Sharma  ')).toBe('priya.sharma');
    expect(nameToEmailLocalPart('Karan  Singh  Choudhary')).toBe('karan.singh.choudhary');
    expect(nameToEmailLocalPart("Anne-Marie O'Neil")).toBe('anne.marie.o.neil');
  });

  it('strips accents to plain ASCII', () => {
    expect(employeeEmailFromName('José García')).toBe('jose.garcia@dreams.local');
  });

  it('handles a single-word name', () => {
    expect(employeeEmailFromName('Ravi')).toBe('ravi@dreams.local');
  });

  it('returns an empty string when the name has no letters or digits', () => {
    expect(employeeEmailFromName('   ')).toBe('');
    expect(employeeEmailFromName('---')).toBe('');
  });

  it('adds a numeric suffix only when two people share a name', async () => {
    const taken = new Set(['priya.sharma@dreams.local', 'priya.sharma2@dreams.local']);
    expect(await uniqueEmployeeEmail('Priya Sharma', (e) => taken.has(e))).toBe('priya.sharma3@dreams.local');
    expect(await uniqueEmployeeEmail('Anita Verma', (e) => taken.has(e))).toBe('anita.verma@dreams.local');
  });

  it('recognises addresses on the employee domain and rejects other domains / malformed local parts', () => {
    expect(isNameBasedEmployeeEmail('priya.sharma@dreams.local')).toBe(true);
    expect(isNameBasedEmployeeEmail('ravi@dreams.local')).toBe(true); // single-word name
    expect(isNameBasedEmployeeEmail('priya..sharma@dreams.local')).toBe(false);
    expect(isNameBasedEmployeeEmail('priya.sharma@dreamz.local')).toBe(false); // legacy demo domain
    expect(isNameBasedEmployeeEmail('priya.sharma@gmail.com')).toBe(false);
    // Role mailboxes such as hr@dreams.local have the same shape as a one-word name; the rename script
    // (scripts/rename-employee-emails.ts) keeps the role-mailbox list and converts those accounts.
  });
});
