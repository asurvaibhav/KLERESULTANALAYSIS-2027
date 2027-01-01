export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface OnboardingTemplateVars {
  fullName: string;
  email: string;
  username: string;
  temporaryPassword: string;
  loginUrl: string;
  activateUrl: string;
  expiryHours: number;
}

export function renderOnboardingEmail(vars: OnboardingTemplateVars) {
  const subject = 'Activate your KLE College Result System account';
  const text = [
    `Hello ${vars.fullName},`,
    '',
    'An administrator has created your account on the KLE College Result System.',
    '',
    `Your username is: ${vars.username}`,
    `Your temporary password is: ${vars.temporaryPassword}`,
    '',
    `To activate your account (valid for ${vars.expiryHours} hours):`,
    `1. Open the activation portal: ${vars.activateUrl}`,
    '2. Enter your registered mobile number to receive a 6-digit verification OTP by SMS.',
    '3. Enter your email, temporary password, and choose a new secure password.',
    '',
    'Do not share these credentials with anyone.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 560px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color: #ea580c; margin-bottom: 12px;">KLE College Result System — Account Created</h2>
      <p>Hello ${escapeHtml(vars.fullName)},</p>
      <p>An administrator has created your portal account. Use the credentials below within <strong>${vars.expiryHours} hours</strong> to activate your account:</p>
      <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 14px; margin: 16px 0;">
        <p style="margin: 0 0 8px 0;"><strong>Account Credentials</strong></p>
        <p style="margin: 4px 0;">Username: <strong style="font-family: monospace; font-size: 15px;">${escapeHtml(vars.username)}</strong></p>
        <p style="margin: 4px 0;">Email: <strong>${escapeHtml(vars.email)}</strong></p>
        <p style="margin: 4px 0;">Temporary Password: <strong style="font-family: monospace; font-size: 15px;">${escapeHtml(vars.temporaryPassword)}</strong></p>
      </div>
      <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px; margin: 16px 0;">
        <p style="margin: 0 0 8px 0;"><strong>Activation Steps</strong></p>
        <p style="margin: 4px 0;">1. Open <a href="${escapeHtml(vars.activateUrl)}">${escapeHtml(vars.activateUrl)}</a></p>
        <p style="margin: 4px 0;">2. Enter your registered mobile number for a 6-digit verification OTP via SMS.</p>
        <p style="margin: 4px 0;">3. Enter your email, temporary password, and set your new password.</p>
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

export function renderOnboardingSms(vars: {
  activateUrl: string;
  expiryHours: number;
}): string {
  return `KLE College Result System: Your account was created. Activate within ${vars.expiryHours} hours at ${vars.activateUrl}`;
}
