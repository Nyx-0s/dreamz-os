import { describe, it, expect } from 'vitest';
import { encryptSensitive, decryptSensitive, maskValue } from './crypto';

describe('crypto', () => {
  it('encrypts and decrypts sensitive values', () => {
    const enc = encryptSensitive('A1234567');
    expect(enc).toBeTruthy();
    expect(enc).not.toContain('A1234567');
    expect(decryptSensitive(enc)).toBe('A1234567');
  });

  it('masks values', () => {
    expect(maskValue('A1234567', 4)).toBe('****4567');
    expect(maskValue('123', 4)).toBe('***');
    expect(maskValue(null)).toBeNull();
  });
});
