export type SemesterTerm = 'ODD' | 'EVEN';

/**
 * Computes whether a semester number belongs to the ODD or EVEN term.
 */
export function semesterTerm(semesterNumber: number): SemesterTerm {
  return Math.abs(Math.trunc(semesterNumber)) % 2 === 1 ? 'ODD' : 'EVEN';
}

export function getSemestersForTerm(
  durationSemesters: number,
  term: SemesterTerm
): number[] {
  const result: number[] = [];
  for (let n = 1; n <= durationSemesters; n += 1) {
    if (semesterTerm(n) === term) {
      result.push(n);
    }
  }
  return result;
}

export function formatTermLabel(term: SemesterTerm): string {
  return term === 'ODD' ? 'Odd semesters' : 'Even semesters';
}

export function formatDefaultExamName(
  examTypeName: string,
  term: SemesterTerm,
  yearLabel: string
): string {
  const termWord = term === 'ODD' ? 'Odd Semester' : 'Even Semester';
  return `${examTypeName} - ${termWord} ${yearLabel}`.trim();
}

/**
 * Normalizes an Indian 10-digit mobile number to E.164 format (+91XXXXXXXXXX).
 * Returns null if input is not a valid 10-digit Indian mobile starting with 6-9.
 */
export function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  if (/^91[6-9]\d{9}$/.test(digits)) {
    return `+${digits}`;
  }
  if (/^0?[6-9]\d{9}$/.test(digits)) {
    const ten = digits.startsWith('0') ? digits.slice(1) : digits;
    return `+91${ten}`;
  }
  return null;
}

export function isValidIndianPhone(raw: string): boolean {
  return normalizeIndianPhone(raw) !== null;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function maskPhone(phone: string): string {
  const normalized = normalizeIndianPhone(phone) ?? phone.trim();
  if (normalized.length < 4) return '******';
  return `${normalized.slice(0, 3)}******${normalized.slice(-4)}`;
}

// Alphabet excluding ambiguous I, l, 1, O, 0
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '@#$%&*!';

function randomInt(max: number): number {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    const limit = Math.floor(0xffffffff / max) * max;
    let x = 0;
    do {
      globalThis.crypto.getRandomValues(arr);
      x = arr[0];
    } while (x >= limit);
    return x % max;
  }
  return Math.floor(Math.random() * max);
}

/**
 * Generates a 12-character temporary password with mixed case, digits, and symbol,
 * excluding ambiguous characters (I, l, 1, O, 0).
 */
export function generateTemporaryPassword(length = 12): string {
  const chars: string[] = [
    UPPER[randomInt(UPPER.length)],
    LOWER[randomInt(LOWER.length)],
    DIGITS[randomInt(DIGITS.length)],
    SYMBOLS[randomInt(SYMBOLS.length)],
  ];
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  while (chars.length < length) {
    chars.push(all[randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Very weak' | 'Weak' | 'Fair' | 'Strong' | 'Very strong';
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) return { score: 0, label: 'Very weak' };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password) && password.length >= 10) score += 1;
  const clamped = Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    0: 'Very weak',
    1: 'Weak',
    2: 'Fair',
    3: 'Strong',
    4: 'Very strong',
  };
  return { score: clamped, label: labels[clamped] };
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown device';
  const ua = userAgent;
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'curl';

  let os = 'Unknown OS';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} on ${os}`;
}
