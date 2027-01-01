import {
  buildAppUrl,
  escapeHtml,
  wrapEmailLayout,
  type RenderedEmailTemplate,
} from './escapeHtml.ts';

export interface OnboardingEmailInput {
  fullName: string;
  username: string;
  temporaryPassword: string;
  appPublicUrl: string;
  ttlHours: number;
  expiresAtIso: string;
}

export function renderOnboardingEmail(
  input: OnboardingEmailInput
): RenderedEmailTemplate {
  const activateUrl = buildAppUrl(input.appPublicUrl, '/activate');
  const safeName = escapeHtml(input.fullName);
  const safeUsername = escapeHtml(input.username);
  const safeTempPwd = escapeHtml(input.temporaryPassword);
  const safeUrl = escapeHtml(activateUrl);
  const safeExpiry = escapeHtml(input.expiresAtIso);
  const safeHours = escapeHtml(String(input.ttlHours));

  const subject =
    'Your KLE College Result System account credentials & activation link';

  const html = wrapEmailLayout({
    title: 'Activate Your Institutional Account',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 16px;">An administrator has created your account for the KLE College Result Analysis System. Use the temporary credentials below and complete mobile OTP verification within <strong>${safeHours} hours</strong> (expires ${safeExpiry}).</p>
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#FAFAFA;border:1px solid #ECECEC;border-radius:12px;padding:16px;margin-bottom:16px;">
        <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Username</td><td style="padding:4px 0;font-size:14px;font-weight:700;font-family:monospace;color:#111827;">${safeUsername}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Temporary Password</td><td style="padding:4px 0;font-size:14px;font-weight:700;font-family:monospace;color:#111827;">${safeTempPwd}</td></tr>
        <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Validity</td><td style="padding:4px 0;font-size:13px;color:#111827;">${safeHours} hours (until ${safeExpiry})</td></tr>
      </table>
      <p style="margin:0 0 16px;">
        <a href="${safeUrl}" style="display:inline-block;padding:11px 20px;background:#B45309;color:#FFFFFF;text-decoration:none;font-weight:700;border-radius:10px;">Activate your account</a>
      </p>
      <p style="margin:0 0 8px;font-weight:700;color:#111827;">How to activate your account:</p>
      <ol style="margin:0 0 16px;padding-left:20px;">
        <li>Open the activation link: <a href="${safeUrl}" style="color:#B45309;">${safeUrl}</a></li>
        <li>Enter your registered 10-digit mobile number to receive an SMS verification code.</li>
        <li>Enter the 6-digit SMS OTP code to verify your mobile number.</li>
        <li>Enter your registered email address, temporary password above, and choose your new personal password.</li>
      </ol>
      <p style="margin:0;font-size:12px;color:#6B7280;">No SMS is sent until you start activation. Never share your temporary password with anyone.</p>
    `,
  });

  const text = [
    `Hello ${input.fullName},`,
    '',
    'Your KLE College Result System account has been created.',
    `Username: ${input.username}`,
    `Temporary Password: ${input.temporaryPassword}`,
    `Activation Link: ${activateUrl}`,
    `Validity: ${input.ttlHours} hours (expires ${input.expiresAtIso})`,
    '',
    'Follow these 4 steps to activate:',
    `1. Open ${activateUrl}`,
    '2. Enter your registered mobile number to request an SMS code.',
    '3. Enter the SMS OTP code.',
    '4. Enter your email and the temporary password, then choose a new password.',
  ].join('\n');

  return { subject, html, text };
}
