import type { EdgeConfig } from './env.ts';
import type { SafeLogger } from './log.ts';
import { maskEmail } from './phone.ts';
import {
  BLOCKED_SMTP_PORTS,
  EMAIL_PROVIDER_ENDPOINTS,
  EMAIL_PROVIDER_HEADERS,
} from './providers.ts';

export interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

export interface EmailSendResult {
  ok: boolean;
  providerReference?: string;
  error?: string;
}

export type EmailDriverImpl = (
  config: EdgeConfig,
  message: SendEmailParams,
  logger: SafeLogger
) => Promise<EmailSendResult>;

export function parseFromHeader(raw: string): { email: string; name?: string } {
  const match = raw.match(/^\s*(.+?)\s*<([^>]+)>\s*$/);
  if (match) {
    const name = match[1]!.replace(/^["']|["']$/g, '').trim();
    const email = match[2]!.trim();
    return name ? { email, name } : { email };
  }
  return { email: raw.trim() };
}

export function isEmailConfigured(config: EdgeConfig): boolean {
  if (config.emailDriver === 'resend') {
    return Boolean(config.resendApiKey && config.mailFrom);
  }
  if (config.emailDriver === 'brevo') {
    return Boolean(config.brevoApiKey && config.mailFrom);
  }
  if (config.emailDriver === 'smtp') {
    const isBlocked = (BLOCKED_SMTP_PORTS as readonly number[]).includes(config.smtpPort);
    return Boolean(
      config.smtpHost &&
      config.smtpPort &&
      !isBlocked &&
      config.smtpUser &&
      config.smtpPass &&
      config.mailFrom
    );
  }
  return config.appEnv === 'development' && config.emailDriver === 'console';
}

/**
 * Driver: Resend (HTTPS API)
 * Endpoint: POST https://api.resend.com/emails
 */
async function sendViaResend(
  config: EdgeConfig,
  message: SendEmailParams
): Promise<EmailSendResult> {
  if (!config.resendApiKey) {
    return { ok: false, error: 'RESEND_API_KEY is not configured.' };
  }

  const payload: Record<string, unknown> = {
    from: config.mailFrom,
    to: [message.to],
    subject: message.subject,
    html: message.html,
    text: message.text,
  };

  const replyTo = message.replyTo || config.mailReplyTo;
  if (replyTo) {
    payload.reply_to = [replyTo];
  }

  try {
    const res = await fetch(EMAIL_PROVIDER_ENDPOINTS.resend, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': EMAIL_PROVIDER_HEADERS.resendUserAgent,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Resend API error HTTP ${res.status}: ${errText.slice(0, 300)}`,
      };
    }

    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, providerReference: json.id ?? `resend-${Date.now()}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Resend network error: ${msg}` };
  }
}

/**
 * Driver: Brevo / Sendinblue (HTTPS API)
 * Endpoint: POST https://api.brevo.com/v3/smtp/email
 */
async function sendViaBrevo(
  config: EdgeConfig,
  message: SendEmailParams
): Promise<EmailSendResult> {
  if (!config.brevoApiKey) {
    return { ok: false, error: 'BREVO_API_KEY is not configured.' };
  }

  const sender = parseFromHeader(config.mailFrom);
  const payload: Record<string, unknown> = {
    sender,
    to: [{ email: message.to }],
    subject: message.subject,
    htmlContent: message.html,
    textContent: message.text,
  };

  const replyTo = message.replyTo || config.mailReplyTo;
  if (replyTo) {
    payload.replyTo = parseFromHeader(replyTo);
  }

  try {
    const res = await fetch(EMAIL_PROVIDER_ENDPOINTS.brevo, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': config.brevoApiKey,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        error: `Brevo API error HTTP ${res.status}: ${errText.slice(0, 300)}`,
      };
    }

    const json = (await res.json().catch(() => ({}))) as { messageId?: string };
    return { ok: true, providerReference: json.messageId ?? `brevo-${Date.now()}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Brevo network error: ${msg}` };
  }
}

/**
 * Helper to encode UTF-8 string to base64
 */
function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/**
 * Driver: Direct SMTP Client for Deno Edge Functions
 * Used ONLY when provider supports non-blocked ports (e.g. Amazon SES port 2587 or SendGrid port 2525).
 * Supabase Edge Functions firewall strictly blocks ports 25, 465, and 587.
 */
async function sendViaSmtp(
  config: EdgeConfig,
  message: SendEmailParams
): Promise<EmailSendResult> {
  const port = config.smtpPort;
  if ((BLOCKED_SMTP_PORTS as readonly number[]).includes(port)) {
    return {
      ok: false,
      error: `SMTP port ${port} is blocked by Supabase Edge Functions. Ports 25, 465, and 587 cannot make outbound connections. Use an alternative port like 2587 (Amazon SES) or 2525 (SendGrid/Mailgun), or switch to an HTTPS email driver (EMAIL_DRIVER=resend or brevo).`,
    };
  }

  if (!config.smtpHost || !config.smtpUser || !config.smtpPass) {
    return {
      ok: false,
      error: 'SMTP_HOST, SMTP_USER, and SMTP_PASS must all be configured when EMAIL_DRIVER=smtp.',
    };
  }

  // Check if Deno socket API is available in this runtime
  if (typeof Deno === 'undefined' || typeof Deno.connect !== 'function') {
    return {
      ok: false,
      error: 'Deno raw TCP sockets are unavailable in the current execution environment.',
    };
  }

  const senderObj = parseFromHeader(config.mailFrom);
  const senderEmail = senderObj.email;
  const timeoutMs = config.smtpTimeoutMs || 10_000;
  const messageId = `<smtp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}@${config.smtpHost}>`;

  let conn: Deno.Conn | null = null;
  const timer = { id: 0 as unknown };

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer.id = setTimeout(() => {
        reject(new Error(`SMTP connection to ${config.smtpHost}:${port} timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
    });

    const connectPromise = (async (): Promise<Deno.Conn> => {
      if (config.smtpSecure) {
        return await Deno.connectTls({
          hostname: config.smtpHost,
          port,
        });
      }
      return await Deno.connect({
        hostname: config.smtpHost,
        port,
      });
    })();

    conn = await Promise.race([connectPromise, timeoutPromise]);

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const buffer = new Uint8Array(4096);

    async function readResponse(): Promise<{ code: number; text: string }> {
      let accumulated = '';
      while (true) {
        const n = await conn!.read(buffer);
        if (n === null || n === 0) {
          throw new Error('SMTP connection closed unexpectedly by remote host.');
        }
        accumulated += decoder.decode(buffer.subarray(0, n));
        const lines = accumulated.split('\r\n').filter(Boolean);
        const lastLine = lines[lines.length - 1];
        if (lastLine && /^\d{3}\s/.test(lastLine)) {
          const code = Number.parseInt(lastLine.slice(0, 3), 10);
          return { code, text: accumulated };
        }
      }
    }

    async function sendCommand(cmd: string): Promise<{ code: number; text: string }> {
      await conn!.write(encoder.encode(`${cmd}\r\n`));
      return await readResponse();
    }

    // 1. Initial 220 greeting
    const greeting = await readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Unexpected SMTP greeting response: ${greeting.code} ${greeting.text}`);
    }

    // 2. EHLO handshake
    const ehlo1 = await sendCommand(`EHLO localhost`);
    if (ehlo1.code !== 250) {
      throw new Error(`EHLO handshake rejected: ${ehlo1.code} ${ehlo1.text}`);
    }

    // 3. STARTTLS upgrade if requested and connection is not already TLS
    if (!config.smtpSecure && ehlo1.text.includes('STARTTLS') && typeof Deno.startTls === 'function') {
      const startTlsRes = await sendCommand('STARTTLS');
      if (startTlsRes.code === 220) {
        conn = await Deno.startTls(conn, { hostname: config.smtpHost });
        const ehlo2 = await sendCommand(`EHLO localhost`);
        if (ehlo2.code !== 250) {
          throw new Error(`EHLO after STARTTLS rejected: ${ehlo2.code} ${ehlo2.text}`);
        }
      }
    }

    // 4. AUTH LOGIN
    const authStart = await sendCommand('AUTH LOGIN');
    if (authStart.code !== 334) {
      throw new Error(`AUTH LOGIN initiation failed: ${authStart.code} ${authStart.text}`);
    }

    const authUser = await sendCommand(toBase64(config.smtpUser));
    if (authUser.code !== 334) {
      throw new Error('SMTP authentication rejected username.');
    }

    const authPass = await sendCommand(toBase64(config.smtpPass));
    if (authPass.code !== 235) {
      throw new Error('SMTP authentication rejected password (check SMTP_USER/SMTP_PASS).');
    }

    // 5. Envelope sender & recipient
    const mailFromRes = await sendCommand(`MAIL FROM:<${senderEmail}>`);
    if (mailFromRes.code !== 250) {
      throw new Error(`MAIL FROM rejected: ${mailFromRes.code} ${mailFromRes.text}`);
    }

    const rcptToRes = await sendCommand(`RCPT TO:<${message.to}>`);
    if (rcptToRes.code !== 250) {
      throw new Error(`RCPT TO rejected: ${rcptToRes.code} ${rcptToRes.text}`);
    }

    // 6. DATA command
    const dataCmdRes = await sendCommand('DATA');
    if (dataCmdRes.code !== 354) {
      throw new Error(`DATA initiation rejected: ${dataCmdRes.code} ${dataCmdRes.text}`);
    }

    // 7. Compose RFC 5322 MIME message
    const boundary = `kle_boundary_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const replyTo = message.replyTo || config.mailReplyTo;

    const mimeHeaders = [
      `From: ${config.mailFrom}`,
      `To: ${message.to}`,
      replyTo ? `Reply-To: ${replyTo}` : '',
      `Subject: ${message.subject}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: ${messageId}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ].filter(Boolean).join('\r\n');

    const mimeBody = [
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: 7bit',
      '',
      message.text,
      `--${boundary}`,
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: 7bit',
      '',
      message.html,
      `--${boundary}--`,
    ].join('\r\n');

    const fullMessage = `${mimeHeaders}\r\n\r\n${mimeBody}\r\n.`;
    const dataSendRes = await sendCommand(fullMessage);
    if (dataSendRes.code !== 250) {
      throw new Error(`Message data rejected by server: ${dataSendRes.code} ${dataSendRes.text}`);
    }

    // 8. QUIT
    await sendCommand('QUIT').catch(() => null);

    return { ok: true, providerReference: messageId };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `SMTP dispatch error: ${raw}` };
  } finally {
    clearTimeout(timer.id as number);
    if (conn) {
      try {
        conn.close();
      } catch {
        // ignore close errors
      }
    }
  }
}

/**
 * Driver: Console (Development Only)
 */
function sendViaConsole(
  config: EdgeConfig,
  message: SendEmailParams,
  logger: SafeLogger
): EmailSendResult {
  if (config.appEnv === 'production') {
    return {
      ok: false,
      error: 'EMAIL_DRIVER=console is prohibited when APP_ENV=production.',
    };
  }

  logger.info('Email dispatched via console driver (development mode)', {
    to: maskEmail(message.to),
    subject: message.subject,
    mailFrom: maskEmail(config.mailFrom),
  });

  return { ok: true, providerReference: `console-${Date.now()}` };
}

/**
 * Primary Email Dispatch Function
 * All drivers share the interface `sendEmail({ to, subject, html, text, replyTo })`
 * and return `{ ok: boolean, providerReference?: string, error?: string }`.
 */
export async function sendEmail(
  config: EdgeConfig,
  params: SendEmailParams,
  logger: SafeLogger
): Promise<EmailSendResult> {
  const driver = config.emailDriver;

  if (driver === 'resend') {
    return await sendViaResend(config, params);
  }

  if (driver === 'brevo') {
    return await sendViaBrevo(config, params);
  }

  if (driver === 'smtp') {
    return await sendViaSmtp(config, params);
  }

  if (driver === 'console') {
    return sendViaConsole(config, params, logger);
  }

  return {
    ok: false,
    error: `Unsupported EMAIL_DRIVER: "${String(driver)}". Supported drivers: resend, brevo, smtp, console.`,
  };
}

/**
 * Driver adapter for outbox processing.
 * Throws when result.ok === false to allow the outbox retry loop to capture error state.
 */
export const sendEmailViaDriver: EmailDriverImpl = async (
  config,
  message,
  logger
): Promise<EmailSendResult> => {
  const result = await sendEmail(config, message, logger);
  if (!result.ok) {
    throw new Error(result.error || 'Email driver dispatch failed.');
  }
  return result;
};
