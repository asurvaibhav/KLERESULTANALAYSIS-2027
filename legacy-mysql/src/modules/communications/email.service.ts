import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env.js';

export interface EmailSendInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

let pooledTransporter: Transporter | null = null;
let testTransporter: Transporter | null = null;

export function setEmailTransporterForTest(transporter: Transporter | null): void {
  testTransporter = transporter;
}

export function resetEmailTransporter(): void {
  if (pooledTransporter && typeof pooledTransporter.close === 'function') {
    pooledTransporter.close();
  }
  pooledTransporter = null;
}

export function assertNoHeaderInjection(value: string, fieldName: string): void {
  if (/[\r\n\0]/.test(value)) {
    throw new Error(`Invalid characters detected in email ${fieldName}.`);
  }
}

export function validateEmailAddress(email: string): string {
  const trimmed = email.trim();
  assertNoHeaderInjection(trimmed, 'recipient');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    throw new Error('Recipient email address is invalid.');
  }
  return trimmed;
}

export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const angleMatch = trimmed.match(/<([^>]+)>/);
  const raw = angleMatch ? angleMatch[1] : trimmed;
  const [local, domain] = raw.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function isEmailConfigured(): boolean {
  return Boolean(testTransporter || env.smtp.host.trim());
}

export function getEmailChannelStatus() {
  const configured = isEmailConfigured();
  const host = env.smtp.host.trim();
  const providerName = testTransporter
    ? 'Test Transport (jsonTransport)'
    : !host
    ? 'Not configured'
    : host.includes('mailpit') || env.smtp.port === 1025
    ? 'SMTP (Mailpit)'
    : `SMTP (${host}:${env.smtp.port})`;

  return {
    configured,
    providerName,
    senderMasked: env.smtp.mailFrom ? maskEmailAddress(env.smtp.mailFrom) : 'Not set',
  };
}

function getTransporter(): Transporter {
  if (testTransporter) return testTransporter;
  if (!env.smtp.host.trim()) {
    throw new Error('SMTP_HOST is not configured.');
  }
  if (!pooledTransporter) {
    pooledTransporter = nodemailer.createTransport({
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth:
        env.smtp.user && env.smtp.pass
          ? { user: env.smtp.user, pass: env.smtp.pass }
          : undefined,
    });
  }
  return pooledTransporter;
}

export async function sendRawEmail(
  input: EmailSendInput
): Promise<{ messageId: string }> {
  const to = validateEmailAddress(input.to);
  const subject = input.subject.trim();
  assertNoHeaderInjection(subject, 'subject');
  assertNoHeaderInjection(env.smtp.mailFrom, 'sender');
  if (!subject) {
    throw new Error('Email subject cannot be empty.');
  }

  const transporter = getTransporter();
  const info = await transporter.sendMail({
    from: env.smtp.mailFrom,
    to,
    subject,
    text: input.text,
    html: input.html,
  });

  return { messageId: String(info.messageId ?? 'sent') };
}
