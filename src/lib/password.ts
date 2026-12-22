import { randomInt } from 'crypto';

/**
 * Password policy for Dreamz OS.
 * - No password is ever hardcoded or logged server-side (temp passwords are returned once to the admin who issued them).
 * - Only bcrypt hashes are stored.
 */
export const PASSWORD_MIN_LENGTH = 12;

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%^&*-_=+?';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

/** Cryptographically strong temporary password, guaranteed to satisfy the policy. */
export function generateTemporaryPassword(length = 16): string {
  const len = Math.max(PASSWORD_MIN_LENGTH, Math.min(64, length));
  const chars: string[] = [
    UPPER[randomInt(UPPER.length)],
    LOWER[randomInt(LOWER.length)],
    DIGITS[randomInt(DIGITS.length)],
    SYMBOLS[randomInt(SYMBOLS.length)],
  ];
  while (chars.length < len) chars.push(ALL[randomInt(ALL.length)]);
  // Fisher-Yates with CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Returns null when valid, otherwise a human-readable reason. */
export function passwordPolicyError(password: string): string | null {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (password.length > 200) return 'Password is too long';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) return 'Password must include upper and lower case letters';
  if (!/[0-9]/.test(password)) return 'Password must include a number';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include a symbol';
  return null;
}
