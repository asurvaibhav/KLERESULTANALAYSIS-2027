import crypto from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';

export interface EmailSendResult {
  sent: boolean;
  message: string;
  messageId?: string;
}

export interface FacultyInviteEmailParams {
  name: string;
  createdBy: string;
  roleAndCourse: string;
  username: string;
  temporaryPassword: string;
  activationLink: string;
  expiry: string;
}

export interface OtpEmailParams {
  code: string;
  minutes: number;
}

interface OutboundEmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Default HTML templates using your exact {{{...}}} placeholders.
 * Replace the template strings below with your custom HTML files at any time
 * while keeping the placeholder tokens intact.
 */
export const FACULTY_INVITE_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background-color:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F2937;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #ECECEC;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#FFF7EA;border-bottom:1px solid #F5DFB5;">
        <h1 style="margin:0;font-size:18px;line-height:24px;color:#111827;">Your KLE College Result System account</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:22px;color:#374151;">
        <p style="margin:0 0 12px;">Hello <strong>{{{name}}}</strong>,</p>
        <p style="margin:0 0 16px;">{{{created_by}}} created your account for the KLE College Result System ({{{role_and_course}}}). Use the credentials below to activate your account within <strong>{{{expiry}}}</strong>.</p>
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#FAFAFA;border:1px solid #ECECEC;border-radius:12px;padding:16px;margin-bottom:16px;">
          <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Role &amp; Course</td><td style="padding:4px 0;font-size:14px;font-weight:700;color:#111827;">{{{role_and_course}}}</td></tr>
          <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Username</td><td style="padding:4px 0;font-size:14px;font-weight:700;font-family:monospace;color:#111827;">{{{username}}}</td></tr>
          <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Temporary Password</td><td style="padding:4px 0;font-size:14px;font-weight:700;font-family:monospace;color:#111827;">{{{temporary_password}}}</td></tr>
          <tr><td style="padding:4px 0;font-size:13px;color:#6B7280;">Link Expires In</td><td style="padding:4px 0;font-size:13px;color:#111827;">{{{expiry}}}</td></tr>
        </table>
        <p style="margin:0 0 16px;">
          <a href="{{{activation_link}}}" style="display:inline-block;padding:11px 20px;background:#B45309;color:#FFFFFF;text-decoration:none;font-weight:700;border-radius:10px;">Activate your account</a>
        </p>
        <p style="margin:0 0 12px;font-size:13px;color:#4B5563;">Activation link: <a href="{{{activation_link}}}" style="color:#B45309;">{{{activation_link}}}</a></p>
        <p style="margin:0;font-size:12px;color:#6B7280;">Need help? Reply to this email or contact {{{support_email}}}.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#FAFAFA;border-top:1px solid #ECECEC;font-size:12px;line-height:18px;color:#6B7280;">
        KLE College Result System · Automated Account Notification
      </td>
    </tr>
  </table>
</body>
</html>`;

export const OTP_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:24px;background-color:#FBF8F3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1F2937;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #ECECEC;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:20px 24px;background:#FFF7EA;border-bottom:1px solid #F5DFB5;">
        <h1 style="margin:0;font-size:18px;line-height:24px;color:#111827;">Your verification code</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:22px;color:#374151;">
        <p style="margin:0 0 16px;">Use the 6-digit verification code below to continue activating your KLE College Result System account. This code expires in <strong>{{{minutes}}} minutes</strong>.</p>
        <div style="padding:16px;background:#FAFAFA;border:1px solid #ECECEC;border-radius:12px;text-align:center;margin-bottom:16px;">
          <span style="font-size:28px;font-weight:800;letter-spacing:0.25em;font-family:monospace;color:#111827;">{{{code}}}</span>
        </div>
        <p style="margin:0;font-size:12px;color:#6B7280;">Do not share this code with anyone. If you did not request it, you can ignore this email.</p>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;background:#FAFAFA;border-top:1px solid #ECECEC;font-size:12px;line-height:18px;color:#6B7280;">
        KLE College Result System · Automated Security Notification
      </td>
    </tr>
  </table>
</body>
</html>`;

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function getConfiguredAppPublicUrl(): string | null {
  const raw = (process.env.APP_PUBLIC_URL ?? '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function sanitizeActivationLink(raw: string): string {
  const trimmed = raw.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('INVALID_ACTIVATION_LINK');
  }
  const appPublicUrl = getConfiguredAppPublicUrl();
  if (!appPublicUrl) {
    throw new Error('APP_PUBLIC_URL_MISSING');
  }
  const normalizedLink = parsed.toString();
  if (normalizedLink !== appPublicUrl && !normalizedLink.startsWith(`${appPublicUrl}/`)) {
    throw new Error('ACTIVATION_LINK_ORIGIN_MISMATCH');
  }
  return normalizedLink;
}

function renderTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\{([a-z_]+)\}\}\}/g, (_match, key: string) => {
    const val = values[key] ?? '';
    return escapeHtml(val);
  });
}

function getEmailEnv() {
  const user = (process.env.EMAIL_USER ?? '').trim();
  const pass = (process.env.EMAIL_PASS ?? '').trim();
  const replyTo = (process.env.EMAIL_REPLY_TO ?? '').trim() || user;
  return { user, pass, replyTo };
}

const cacheHmacKey = crypto.randomBytes(32);
let cachedTransporter: Transporter | null = null;
let cachedAuthFingerprint = '';

function computeTransporterCacheKey(user: string, pass: string): string {
  return crypto
    .createHmac('sha256', cacheHmacKey)
    .update(user)
    .update('\0')
    .update(pass)
    .digest('hex');
}

function getTransporter(): Transporter {
  const { user, pass } = getEmailEnv();
  if (!user || !pass) {
    throw new Error('SMTP_CONFIG_MISSING');
  }
  const fingerprint = computeTransporterCacheKey(user, pass);
  if (!cachedTransporter || cachedAuthFingerprint !== fingerprint) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user,
        pass,
      },
    });
    cachedAuthFingerprint = fingerprint;
  }
  return cachedTransporter;
}

/**
 * Single provider adapter. To swap Gmail SMTP (nodemailer) for Resend later,
 * replace only the body of this function.
 */
async function deliverEmail(payload: OutboundEmailPayload): Promise<EmailSendResult> {
  const { user, pass, replyTo } = getEmailEnv();
  if (!user || !pass) {
    return {
      sent: false,
      message: 'Email not sent: EMAIL_USER or EMAIL_PASS is not configured on the server.',
    };
  }

  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: `KLE College Result System <${user}>`,
      to: payload.to,
      replyTo,
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    });
    return {
      sent: true,
      message: 'Email sent successfully.',
      messageId: info.messageId,
    };
  } catch {
    console.error('[emailService] code=SMTP_DELIVERY_FAILED');
    return {
      sent: false,
      message: 'Email could not be sent right now. The account action was preserved.',
    };
  }
}

export async function sendFacultyInviteEmail(
  toEmail: string,
  params: FacultyInviteEmailParams
): Promise<EmailSendResult> {
  let safeLink: string;
  try {
    safeLink = sanitizeActivationLink(params.activationLink);
  } catch (err) {
    const code =
      err instanceof Error && err.message === 'APP_PUBLIC_URL_MISSING'
        ? 'APP_PUBLIC_URL_MISSING'
        : err instanceof Error && err.message === 'ACTIVATION_LINK_ORIGIN_MISMATCH'
        ? 'ACTIVATION_LINK_ORIGIN_MISMATCH'
        : 'INVALID_ACTIVATION_LINK';
    console.error(`[emailService] code=${code}`);
    return {
      sent: false,
      message:
        code === 'APP_PUBLIC_URL_MISSING'
          ? 'Email not sent: APP_PUBLIC_URL is not configured on the server.'
          : 'Email not sent: activation link is invalid.',
    };
  }

  const { replyTo } = getEmailEnv();
  const subject = 'Your KLE College Result System account';

  const html = renderTemplate(FACULTY_INVITE_HTML_TEMPLATE, {
    name: params.name,
    created_by: params.createdBy,
    role_and_course: params.roleAndCourse,
    username: params.username,
    temporary_password: params.temporaryPassword,
    activation_link: safeLink,
    expiry: params.expiry,
    support_email: replyTo,
  });

  const text = [
    `Hello ${params.name},`,
    '',
    `${params.createdBy} created your account for the KLE College Result System (${params.roleAndCourse}).`,
    `Username: ${params.username}`,
    `Temporary Password: ${params.temporaryPassword}`,
    `Activation Link: ${safeLink}`,
    `Expires In: ${params.expiry}`,
    '',
    replyTo ? `Support: ${replyTo}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return deliverEmail({
    to: toEmail.trim(),
    subject,
    html,
    text,
  });
}

export async function sendOtpEmail(
  toEmail: string,
  params: OtpEmailParams
): Promise<EmailSendResult> {
  const subject = 'Your verification code';
  const minutesStr = String(params.minutes);

  const html = renderTemplate(OTP_HTML_TEMPLATE, {
    code: params.code,
    minutes: minutesStr,
  });

  const text = [
    `Your KLE College Result System verification code is: ${params.code}`,
    `It expires in ${minutesStr} minutes. Do not share it with anyone.`,
  ].join('\n');

  return deliverEmail({
    to: toEmail.trim(),
    subject,
    html,
    text,
  });
}
