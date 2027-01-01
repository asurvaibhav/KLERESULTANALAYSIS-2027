const COMMON_PASSWORDS = new Set([
  'password',
  'password123',
  'password@123',
  '12345678',
  '123456789',
  'qwerty123',
  'admin123',
  'admin@123',
  'welcome123',
  'kle@1234',
  'klecollege',
  'letmein123',
  'pass@1234',
  'faculty@123',
  'changeme123',
  'abc@1234',
]);

export interface PasswordPolicyInput {
  newPassword: string;
  temporaryOrCurrentPassword?: string;
  username?: string | null;
  email?: string | null;
}

export interface PasswordPolicyResult {
  valid: boolean;
  reason?: string;
}

export function validatePasswordPolicy(
  input: PasswordPolicyInput
): PasswordPolicyResult {
  const pwd = input.newPassword;
  if (pwd.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (pwd.length > 128) {
    return { valid: false, reason: 'Password must not exceed 128 characters.' };
  }
  if (!/[A-Z]/.test(pwd)) {
    return { valid: false, reason: 'Password must contain at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(pwd)) {
    return { valid: false, reason: 'Password must contain at least one lowercase letter.' };
  }
  if (!/\d/.test(pwd)) {
    return { valid: false, reason: 'Password must contain at least one digit.' };
  }
  if (!/[^A-Za-z0-9]/.test(pwd)) {
    return { valid: false, reason: 'Password must contain at least one special character.' };
  }

  const lower = pwd.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) {
    return { valid: false, reason: 'Please choose a less common password.' };
  }

  if (
    input.temporaryOrCurrentPassword &&
    pwd === input.temporaryOrCurrentPassword
  ) {
    return {
      valid: false,
      reason: 'New password must differ from your temporary or current password.',
    };
  }

  const usernameLower = input.username?.trim().toLowerCase() ?? '';
  if (usernameLower.length >= 3 && lower.includes(usernameLower)) {
    return {
      valid: false,
      reason: 'Password must not contain your username.',
    };
  }

  const emailLocal = input.email?.split('@')[0]?.trim().toLowerCase() ?? '';
  if (emailLocal.length >= 3 && lower.includes(emailLocal)) {
    return {
      valid: false,
      reason: 'Password must not contain your email address.',
    };
  }

  return { valid: true };
}
