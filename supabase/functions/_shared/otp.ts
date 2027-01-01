import { csprngInt, bytesToHex, timingSafeEqualBytes } from './crypto.ts';

/**
 * Generates a numeric OTP of length 4 or 6 using unbiased CSPRNG rejection sampling.
 */
export function generateOtpCode(length: 4 | 6 = 6): string {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += String(csprngInt(10));
  }
  return code;
}

async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return new Uint8Array(sig);
}

export async function hmacOtpHash(
  secret: string,
  challengeId: string | number,
  code: string
): Promise<string> {
  const bytes = await hmacSha256Bytes(
    secret,
    `${String(challengeId)}:${code.trim()}`
  );
  return bytesToHex(bytes);
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function verifyOtpHmac(
  secret: string,
  challengeId: string | number,
  submittedCode: string,
  storedHashHex: string
): Promise<boolean> {
  const trimmed = submittedCode.trim();
  if (!/^\d{4,6}$/.test(trimmed)) return false;
  const computedHex = await hmacOtpHash(secret, challengeId, trimmed);
  const a = hexToBytes(computedHex);
  const b = hexToBytes(storedHashHex);
  if (a.length === 0 || b.length === 0) return false;
  return timingSafeEqualBytes(a, b);
}
