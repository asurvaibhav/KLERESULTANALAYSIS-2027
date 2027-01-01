// Alphabet excluding ambiguous characters (I, l, 1, O, 0)
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '@#$%&*!';

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Unbiased integer in [0, max) using crypto.getRandomValues rejection sampling.
 */
export function csprngInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 0xffffffff) {
    throw new Error('csprngInt max must be a positive 32-bit integer');
  }
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  let value = 0;
  do {
    crypto.getRandomValues(buf);
    value = buf[0]!;
  } while (value >= limit);
  return value % max;
}

export function generateRandomTokenHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    const x = i < a.length ? a[i]! : 0;
    const y = i < b.length ? b[i]! : 0;
    diff |= x ^ y;
  }
  return diff === 0;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  return timingSafeEqualBytes(enc.encode(a), enc.encode(b));
}

/**
 * Generates a 12-character temporary password from CSPRNG containing uppercase,
 * lowercase, digits, and a symbol, excluding ambiguous characters (I, l, 1, O, 0).
 */
export function generateTemporaryPassword(length = 12): string {
  if (length < 8) {
    throw new Error('Temporary password length must be at least 8 characters');
  }
  const chars: string[] = [
    UPPER[csprngInt(UPPER.length)]!,
    LOWER[csprngInt(LOWER.length)]!,
    DIGITS[csprngInt(DIGITS.length)]!,
    SYMBOLS[csprngInt(SYMBOLS.length)]!,
  ];
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  while (chars.length < length) {
    chars.push(all[csprngInt(all.length)]!);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = csprngInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }
  return chars.join('');
}
