import { escapeHtml } from './onboarding.js';
import type { OtpTemplateVars } from './password-reset-otp.js';

export function renderLoginOtpEmail(vars: OtpTemplateVars) {
  const subject = 'Sign-in verification code — KLE College Result System';
  const coreText = `Your KLE College Result System code is ${vars.code}. It expires in ${vars.minutes} minutes. Do not share it.`;
  const text = `Hello ${vars.fullName},\n\n${coreText}\n\nIf you did not try to sign in, change your password or notify your College Admin.`;
  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 520px; margin: 0 auto; line-height: 1.5;">
      <h2 style="color: #ea580c;">Sign-in Verification Code</h2>
      <p>Hello ${escapeHtml(vars.fullName)},</p>
      <p>${escapeHtml(coreText)}</p>
      <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px; text-align: center; margin: 16px 0;">
        <span style="font-family: monospace; font-size: 24px; font-weight: bold; letter-spacing: 4px;">${escapeHtml(vars.code)}</span>
      </div>
    </div>
  `.trim();
  return { subject, text, html };
}

export function renderLoginOtpSms(vars: { code: string; minutes: number }): string {
  return `Your KLE College Result System code is ${vars.code}. It expires in ${vars.minutes} minutes. Do not share it.`;
}
