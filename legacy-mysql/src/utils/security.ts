import crypto from 'node:crypto';
import { env } from '../config/env.js';

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '@#$%&*!';

export function normalizeIndianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0?[6-9]\d{9}$/.test(cleaned)) {
    const ten = cleaned.startsWith('0') ? cleaned.slice(1) : cleaned;
    return `+91${ten}`;
  }
  return null;
}

export function isValidIndianPhone(raw: string): boolean {
  return normalizeIndianPhone(raw) !== null;
}

export function generateTemporaryPassword(length = 12): string {
  const chars: string[] = [
    UPPER[crypto.randomInt(0, UPPER.length)],
    LOWER[crypto.randomInt(0, LOWER.length)],
    DIGITS[crypto.randomInt(0, DIGITS.length)],
    SYMBOLS[crypto.randomInt(0, SYMBOLS.length)],
  ];
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(0, all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hmacOtp(challengeKey: string | number, code: string): string {
  return crypto
    .createHmac('sha256', env.security.otpHmacSecret)
    .update(`${challengeKey}:${code.trim()}`)
    .digest('hex');
}

export function verifyOtpHmac(
  challengeKey: string | number,
  submittedCode: string,
  expectedHash: string
): boolean {
  const actualHash = hmacOtp(challengeKey, submittedCode);
  const a = Buffer.from(actualHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown device';
  let browser = 'Browser';
  if (/Edg\//i.test(userAgent)) browser = 'Edge';
  else if (/Chrome\//i.test(userAgent) && !/Chromium/i.test(userAgent)) browser = 'Chrome';
  else if (/Firefox\//i.test(userAgent)) browser = 'Firefox';
  else if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) browser = 'Safari';
  else if (/curl/i.test(userAgent)) browser = 'curl';

  let os = 'Unknown OS';
  if (/Windows/i.test(userAgent)) os = 'Windows';
  else if (/Android/i.test(userAgent)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(userAgent)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(userAgent)) os = 'macOS';
  else if (/Linux/i.test(userAgent)) os = 'Linux';

  return `${browser} on ${os}`;
}

export type ServerRoleCode =
  | 'SUPER_ADMIN'
  | 'COLLEGE_ADMIN'
  | 'ACADEMIC_COORDINATOR'
  | 'SUBJECT_INCHARGE'
  | 'FACULTY';

const COLLEGE_ADMIN_CREATABLE = new Set<string>([
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY',
]);

export function canCreateRole(
  creatorRoles: readonly string[],
  targetRoles: readonly string[]
): boolean {
  if (targetRoles.length === 0) return false;
  if (creatorRoles.includes('SUPER_ADMIN')) {
    return true;
  }
  if (creatorRoles.includes('COLLEGE_ADMIN')) {
    return targetRoles.every((role) => COLLEGE_ADMIN_CREATABLE.has(role));
  }
  return false;
}

export function generateUsernameBase(email: string): string {
  const local = email.split('@')[0] || 'user';
  const cleaned = local.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return (cleaned || 'user').slice(0, 30);
}

