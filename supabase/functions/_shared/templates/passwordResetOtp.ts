import { DLT_SMS_TEMPLATES } from '../providers.ts';
import {
  escapeHtml,
  wrapEmailLayout,
  type RenderedEmailTemplate,
} from './escapeHtml.ts';

export function renderPasswordResetOtpEmail(input: {
  fullName: string;
  code: string;
  ttlMin: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(input.fullName);
  const safeCode = escapeHtml(input.code);
  const safeMin = escapeHtml(String(input.ttlMin));

  const subject = 'Password Reset Verification Code — KLE College Result System';

  const html = wrapEmailLayout({
    title: 'Password Reset Verification Code',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 16px;">Use the verification code below to reset your KLE College Result Analysis System password. This code expires in <strong>${safeMin} minutes</strong>.</p>
      <div style="padding:16px;background:#FAFAFA;border:1px solid #ECECEC;border-radius:12px;text-align:center;margin-bottom:16px;">
        <span style="font-size:28px;font-weight:800;letter-spacing:0.25em;font-family:monospace;color:#111827;">${safeCode}</span>
      </div>
      <p style="margin:0;font-size:13px;color:#6B7280;">If you did not request a password reset, you can safely ignore this message.</p>
    `,
  });

  const text = [
    `Hello ${input.fullName},`,
    '',
    `Your password reset verification code is: ${input.code}`,
    `It expires in ${input.ttlMin} minutes. Do not share it with anyone.`,
  ].join('\n');

  return { subject, html, text };
}

export function renderActivationOtpEmail(input: {
  fullName: string;
  code: string;
  ttlMin: number;
}): RenderedEmailTemplate {
  const safeName = escapeHtml(input.fullName);
  const safeCode = escapeHtml(input.code);
  const safeMin = escapeHtml(String(input.ttlMin));

  const subject = 'Account Activation Verification Code — KLE College Result System';

  const html = wrapEmailLayout({
    title: 'Account Activation Verification Code',
    bodyHtml: `
      <p style="margin:0 0 12px;">Hello <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 16px;">Use the verification code below to activate your KLE College Result Analysis System account. This code expires in <strong>${safeMin} minutes</strong>.</p>
      <div style="padding:16px;background:#FAFAFA;border:1px solid #ECECEC;border-radius:12px;text-align:center;margin-bottom:16px;">
        <span style="font-size:28px;font-weight:800;letter-spacing:0.25em;font-family:monospace;color:#111827;">${safeCode}</span>
      </div>
      <p style="margin:0;font-size:13px;color:#6B7280;">If you did not request account activation, you can safely ignore this message.</p>
    `,
  });

  const text = [
    `Hello ${input.fullName},`,
    '',
    `Your account activation verification code is: ${input.code}`,
    `It expires in ${input.ttlMin} minutes. Do not share it with anyone.`,
  ].join('\n');

  return { subject, html, text };
}

export function renderOtpSmsText(code: string, ttlMin: number): string {
  return DLT_SMS_TEMPLATES.otpText(code, ttlMin);
}
