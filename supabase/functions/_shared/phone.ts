/**
 * Normalizes a 10-digit Indian mobile number to E.164 format (+91XXXXXXXXXX).
 * Returns null if input is not a valid 10-digit Indian mobile number starting with 6-9.
 */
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

/**
 * Formats an E.164 +91XXXXXXXXXX number into MSG91 Flow format (91XXXXXXXXXX without '+').
 */
export function toMsg91Mobile(raw: string): string | null {
  const e164 = normalizeIndianPhone(raw);
  return e164 ? e164.slice(1) : null;
}

export function maskPhone(raw: string): string {
  const normalized = normalizeIndianPhone(raw) ?? raw.trim();
  if (normalized.length < 4) return '******';
  const last4 = normalized.slice(-4);
  return `+91 ******${last4}`;
}

export function maskEmail(raw: string): string {
  const email = raw.trim();
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return '***';
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (!domain) return '***';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}
