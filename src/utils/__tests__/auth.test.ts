import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  signSessionToken,
  validatePassword,
  validateUsername,
  verifyPassword,
  verifySessionToken,
} from '../../../api/_lib/auth';

describe('api auth helpers', () => {
  it('hashes and verifies passwords with random salt', () => {
    const hash1 = hashPassword('supersecret');
    const hash2 = hashPassword('supersecret');
    expect(hash1).not.toBe(hash2);
    expect(verifyPassword('supersecret', hash1)).toBe(true);
    expect(verifyPassword('wrongpass', hash1)).toBe(false);
    expect(verifyPassword('supersecret', 'invalid')).toBe(false);
  });

  it('signs and verifies session tokens and rejects tampering', () => {
    const token = signSessionToken('u_test123', 'test-secret');
    const verified = verifySessionToken(token, 'test-secret');
    expect(verified?.uid).toBe('u_test123');
    expect(verifySessionToken(token, 'other-secret')).toBeNull();
    expect(verifySessionToken(token + 'x', 'test-secret')).toBeNull();
    expect(verifySessionToken('malformed', 'test-secret')).toBeNull();
  });

  it('validates usernames and passwords properly', () => {
    expect(validateUsername('lee_huang')).toBe('lee_huang');
    expect(validateUsername('ab')).toBeNull();
    expect(validateUsername('bad name!')).toBeNull();
    expect(validatePassword('123456')).toBe('123456');
    expect(validatePassword('12345')).toBeNull();
  });
});
