import { describe, it, expect } from 'vitest';
import {
  normalizeIndianPhone,
  isValidIndianPhone,
  generateTemporaryPassword,
  generateOtpCode,
  hmacOtp,
  verifyOtpHmac,
  sha256Hex,
  canCreateRole,
} from '../utils/security.js';

describe('Server Security & Auth Utilities', () => {
  it('normalizes and validates Indian phone numbers', () => {
    expect(normalizeIndianPhone('9876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('+919876543210')).toBe('+919876543210');
    expect(isValidIndianPhone('9876543210')).toBe(true);
    expect(isValidIndianPhone('0000')).toBe(false);
  });

  it('generates temporary passwords with mixed character sets', () => {
    const pwd = generateTemporaryPassword(12);
    expect(pwd.length).toBe(12);
    expect(/[A-Z]/.test(pwd)).toBe(true);
    expect(/[a-z]/.test(pwd)).toBe(true);
    expect(/[2-9]/.test(pwd)).toBe(true);
    expect(/[@#$%&*!]/.test(pwd)).toBe(true);
  });

  it('generates and verifies HMAC OTP challenges', () => {
    const otp = generateOtpCode();
    expect(otp).toHaveLength(6);
    const challengeKey = 'test-challenge-123';
    const hash = hmacOtp(challengeKey, otp);
    expect(hash).toBeTruthy();
    expect(verifyOtpHmac(challengeKey, otp, hash)).toBe(true);
    expect(verifyOtpHmac(challengeKey, '000000', hash)).toBe(false);
  });

  it('computes sha256 hashes correctly', () => {
    const h = sha256Hex('test-string');
    expect(h).toHaveLength(64);
  });

  it('enforces role creation matrix', () => {
    expect(canCreateRole(['SUPER_ADMIN'], ['FACULTY'])).toBe(true);
    expect(canCreateRole(['COLLEGE_ADMIN'], ['FACULTY', 'SUBJECT_INCHARGE', 'ACADEMIC_COORDINATOR'])).toBe(true);
    expect(canCreateRole(['COLLEGE_ADMIN'], ['SUPER_ADMIN'])).toBe(false);
    expect(canCreateRole(['FACULTY'], ['FACULTY'])).toBe(false);
  });
});
