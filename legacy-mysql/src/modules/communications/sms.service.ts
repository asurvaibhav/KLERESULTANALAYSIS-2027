import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export interface SendSmsInput {
  to: string;
  templateCode: string;
  variables: Record<string, string | number>;
  text: string;
}

export type SmsDriver = (input: SendSmsInput & { normalizedTo: string }) => Promise<{
  providerMessageId: string;
}>;

let testSmsDriver: SmsDriver | null = null;

export function setSmsDriverForTest(driver: SmsDriver | null): void {
  testSmsDriver = driver;
}

/**
 * Normalizes a phone number to E.164 format, defaulting 10-digit Indian mobiles to +91.
 */
export function normalizeE164Phone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0?[6-9]\d{9}$/.test(cleaned)) {
    const ten = cleaned.startsWith('0') ? cleaned.slice(1) : cleaned;
    return `+91${ten}`;
  }
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function maskPhoneNumber(phone: string): string {
  const normalized = normalizeE164Phone(phone) ?? phone.trim();
  if (normalized.length < 4) return '******';
  return `${normalized.slice(0, 3)}******${normalized.slice(-4)}`;
}

/**
 * Redacts OTPs, activation codes (XXXX-XXXX), and secrets before any console/log output.
 */
export function redactSmsPreview(text: string): string {
  return text
    .replace(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/g, '[CODE_REDACTED]')
    .replace(/\b\d{6}\b/g, '[OTP_REDACTED]');
}

export function isSmsConfigured(): boolean {
  if (testSmsDriver) return true;
  if (env.sms.provider === 'console') return true;
  if (env.sms.provider === 'msg91') {
    return Boolean(env.sms.msg91AuthKey && env.sms.senderId);
  }
  if (env.sms.provider === 'twilio') {
    return Boolean(
      env.sms.twilioAccountSid && env.sms.twilioAuthToken && env.sms.twilioFrom
    );
  }
  return false;
}

export function getSmsChannelStatus() {
  const provider = env.sms.provider;
  const providerName =
    provider === 'console'
      ? 'Console (dev)'
      : provider === 'msg91'
      ? 'MSG91 (DLT)'
      : 'Twilio';

  const senderRaw =
    provider === 'twilio' ? env.sms.twilioFrom : env.sms.senderId;

  return {
    configured: isSmsConfigured(),
    providerName,
    senderMasked: senderRaw ? senderRaw : 'Not set',
  };
}

function resolveMsg91TemplateId(templateCode: string): string {
  if (templateCode === 'onboarding') {
    return env.sms.msg91TemplateIdOnboarding;
  }
  return env.sms.msg91TemplateIdOtp;
}

/**
 * Note for Indian deployments (TRAI DLT regulation):
 * SMS delivery via Indian carriers requires a DLT-registered Principal Entity,
 * Sender ID (SMS_SENDER_ID), and pre-approved template text mapped to template_id env vars.
 * The rendered text MUST match the registered DLT template verbatim.
 */
export async function sendSms(
  input: SendSmsInput
): Promise<{ providerMessageId: string }> {
  const normalizedTo = normalizeE164Phone(input.to);
  if (!normalizedTo) {
    throw new Error('Phone number must be a valid E.164 or 10-digit Indian mobile number.');
  }

  if (testSmsDriver) {
    return testSmsDriver({ ...input, normalizedTo });
  }

  if (env.sms.provider === 'console') {
    logger.info(
      {
        channel: 'SMS',
        driver: 'console',
        toMasked: maskPhoneNumber(normalizedTo),
        templateCode: input.templateCode,
        preview: redactSmsPreview(input.text),
      },
      'Console SMS driver dispatched message'
    );
    return { providerMessageId: `console-${Date.now()}` };
  }

  if (env.sms.provider === 'msg91') {
    if (!env.sms.msg91AuthKey) {
      throw new Error('MSG91_AUTH_KEY is not configured.');
    }
    const templateId = resolveMsg91TemplateId(input.templateCode);
    if (!templateId) {
      throw new Error(`MSG91 template id missing for template "${input.templateCode}".`);
    }
    const response = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: env.sms.msg91AuthKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        template_id: templateId,
        sender: env.sms.senderId,
        recipients: [
          {
            mobiles: normalizedTo.replace(/^\+/, ''),
            ...input.variables,
          },
        ],
      }),
    });
    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      throw new Error(`MSG91 delivery failed (${response.status}): ${bodyText.slice(0, 120)}`);
    }
    return { providerMessageId: `msg91-${Date.now()}` };
  }

  // Twilio driver
  if (!env.sms.twilioAccountSid || !env.sms.twilioAuthToken || !env.sms.twilioFrom) {
    throw new Error('Twilio SMS credentials are incomplete.');
  }
  const credentials = Buffer.from(
    `${env.sms.twilioAccountSid}:${env.sms.twilioAuthToken}`
  ).toString('base64');
  const form = new URLSearchParams({
    To: normalizedTo,
    From: env.sms.twilioFrom,
    Body: input.text,
  });
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${env.sms.twilioAccountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    }
  );
  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Twilio delivery failed (${response.status}): ${bodyText.slice(0, 120)}`);
  }
  return { providerMessageId: `twilio-${Date.now()}` };
}
