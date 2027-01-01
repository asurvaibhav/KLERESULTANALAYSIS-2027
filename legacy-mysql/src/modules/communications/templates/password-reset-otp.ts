import { escapeHtml } from './onboarding.js';

export interface OtpTemplateVars {
  fullName: string;
  code: string;
  minutes: number;
}

export function renderPasswordResetOtpEmail(vars: OtpTemplateVars) {
  const subject = 'Password reset verification code — KLE College Result System';
  const coreText = `Your KLE College Result System code is ${vars.code}. It expires in ${vars.minutes} minutes. Do not share it.`;
  const text = `Hello ${vars.fullName},\n\n${coreText}\n\nIf you did not request a password reset, please inform your College Admin immediately.`;
  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 520px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color: #ea580c;">Password Reset Verification</h2>
      <p>Hello ${escapeHtml(vars.fullName)},</p>
      <p>${escapeHtml(coreText)}</p>
      <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px; text-align: center; margin: 16px 0;">
        <span style="font-family: monospace; font-size: 24px; font-weight: bold; letter-spacing: 4px;">${escapeHtml(vars.code)}</span>
      </div>
      <p style="font-size: 13px; color: #4b5563;">If you did not request this reset, contact your College Admin.</p>
    </div>
  `.trim();
  return { subject, text, html };
}

export function renderPasswordResetOtpSms(vars: { code: string; minutes: number }): string {
  return `Your KLE College Result System code is ${vars.code}. It expires in ${vars.minutes} minutes. Do not share it.`;
}
