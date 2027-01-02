/**
 * Employee email policy: every employee's address is their own name — `firstname.lastname@dreams.local`.
 *
 * Used by local dev accounts, the onboarding CLI, the admin "Add user" API and the rename script so
 * that no role-style address (hr@, finance@, admin@ …) is ever created. Purely additive.
 */

export const EMPLOYEE_EMAIL_DOMAIN = 'dreams.local';

/** "Priya  Sharma" -> "priya.sharma"; "R. K. Nair" -> "r.k.nair"; "Ravi" -> "ravi". ASCII letters/digits only. */
export function nameToEmailLocalPart(fullName: string): string {
  return String(fullName || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents: "José" -> "jose"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ') // any run of separators (spaces, dots, dashes, quotes) becomes one space
    .trim()
    .replace(/\s+/g, '.');
}

/** "Priya Sharma" -> "priya.sharma@dreams.local". Returns '' when the name has no usable letters/digits. */
export function employeeEmailFromName(fullName: string, domain: string = EMPLOYEE_EMAIL_DOMAIN): string {
  const local = nameToEmailLocalPart(fullName);
  return local ? `${local}@${domain}` : '';
}

/**
 * First free address for a person: `first.last@domain`, then `first.last2@`, `first.last3@` … when two
 * employees share a name. `isTaken` is asked about each candidate in order.
 */
export async function uniqueEmployeeEmail(
  fullName: string,
  isTaken: (email: string) => Promise<boolean> | boolean,
  domain: string = EMPLOYEE_EMAIL_DOMAIN,
): Promise<string> {
  const base = nameToEmailLocalPart(fullName);
  if (!base) throw new Error('A name with at least one letter or digit is required to build an employee email.');
  let candidate = `${base}@${domain}`;
  for (let n = 2; await isTaken(candidate); n++) {
    candidate = `${base}${n}@${domain}`;
  }
  return candidate;
}

/**
 * New-staff email policy (owner request, 2026-12-31): first name only at the Dreamz Power domain —
 * `"Pooja Khurana"` -> `"pooja@dreamz.local"`, `"Manju"` -> `"manju@dreamz.local"`.
 * Used for accounts created from Settings → People & access (single or bulk). Existing accounts and
 * the older firstname.lastname@dreams.local helpers above are left untouched so no login changes.
 */
export const STAFF_EMAIL_DOMAIN = 'dreamz.local';

/** "Pooja Khurana" -> "pooja@dreamz.local" (first name only). Returns '' when the name has no usable letters/digits. */
export function staffEmailFromName(fullName: string, domain: string = STAFF_EMAIL_DOMAIN): string {
  const first = nameToEmailLocalPart(fullName).split('.')[0] || '';
  return first ? `${first}@${domain}` : '';
}

/** First free first-name address: `pooja@dreamz.local`, then `pooja2@`, `pooja3@` … when the name is already taken. */
export async function uniqueStaffEmail(
  fullName: string,
  isTaken: (email: string) => Promise<boolean> | boolean,
  domain: string = STAFF_EMAIL_DOMAIN,
): Promise<string> {
  const first = nameToEmailLocalPart(fullName).split('.')[0] || '';
  if (!first) throw new Error('A name with at least one letter or digit is required to build an employee email.');
  let candidate = `${first}@${domain}`;
  for (let n = 2; await isTaken(candidate); n++) candidate = `${first}${n}@${domain}`;
  return candidate;
}

/** True when the address follows the firstname.lastname@dreams.local policy. */
export function isNameBasedEmployeeEmail(email: string, domain: string = EMPLOYEE_EMAIL_DOMAIN): boolean {
  const e = String(email || '').trim().toLowerCase();
  return new RegExp(`^[a-z0-9]+(\\.[a-z0-9]+)*@${domain.replace(/\./g, '\\.')}$`).test(e);
}
