/**
 * Verified HTTP provider endpoints, header/payload contracts, and SMTP runtime constraints.
 *
 * Official API Verification:
 * 1. Resend Emails API:
 *    - Endpoint: POST https://api.resend.com/emails
 *    - Headers: Authorization: Bearer <RESEND_API_KEY>, Content-Type: application/json, User-Agent: <agent>
 *    - Request fields:
 *      * from (string, required): e.g. "KLE Result Portal <noreply@yourdomain.edu.in>"
 *      * to (string[], required): array of recipient email strings
 *      * subject (string, required): plain text subject
 *      * html (string, optional/recommended): full HTML markup
 *      * text (string, optional/recommended): plain text alternative
 *      * reply_to (string[], optional): array of reply-to address strings
 *    - Response: HTTP 200 with JSON { id: "4963388f-..." }
 *
 * 2. Brevo (formerly Sendinblue) Transactional Emails API v3:
 *    - Endpoint: POST https://api.brevo.com/v3/smtp/email
 *    - Headers: api-key: <BREVO_API_KEY>, accept: application/json, content-type: application/json
 *    - Request fields:
 *      * sender ({ name?: string; email: string }, required)
 *      * to ([{ email: string; name?: string }], required)
 *      * subject (string, required): plain text subject
 *      * htmlContent (string, required): HTML body
 *      * textContent (string, optional): plain text body
 *      * replyTo ({ name?: string; email: string }, optional)
 *    - Response: HTTP 201 with JSON { messageId: "<...>" }
 *
 * 3. Supabase Edge Runtime SMTP Firewall Constraints:
 *    - Outbound connections to TCP ports 25, 465, and 587 are BLOCKED at the network gateway.
 *    - Traditional SMTP servers (including Gmail SMTP on port 587 or 465) CANNOT be reached.
 *    - Alternative non-standard ports (e.g. Amazon SES on port 2587, SendGrid/Mailgun on port 2525)
 *      are permitted when using custom SMTP drivers.
 */

export const EMAIL_PROVIDER_ENDPOINTS = {
  resend: 'https://api.resend.com/emails',
  brevo: 'https://api.brevo.com/v3/smtp/email',
} as const;

export const EMAIL_PROVIDER_HEADERS = {
  resendUserAgent: 'kle-result-system-edge/1.0',
} as const;

/**
 * Standard SMTP ports blocked by Supabase Edge Functions network infrastructure.
 */
export const BLOCKED_SMTP_PORTS = [25, 465, 587] as const;

/**
 * Known working alternative ports for cloud SMTP relays.
 */
export const ALTERNATIVE_SMTP_PORTS = {
  amazonSes: 2587,
  sendgrid: 2525,
  mailgun: 2525,
  mailersend: 2525,
} as const;

export const DEFAULT_SMTP_CONNECT_TIMEOUT_MS = 10_000;

export const SMS_PROVIDER_ENDPOINTS = {
  msg91Flow: 'https://control.msg91.com/api/v5/flow',
} as const;

export const DLT_SMS_TEMPLATES = {
  otpText: (code: string, ttlMin = 10): string =>
    `Your KLE College Result System verification code is ${code}. It expires in ${ttlMin} minutes. Do not share it with anyone.`,
  testText: (timestampIso: string): string =>
    `KLE College Result System test SMS verification (${timestampIso}).`,
} as const;
