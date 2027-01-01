import type { EdgeConfig } from './env.ts';
import type { SafeLogger } from './log.ts';
import { maskPhone, toMsg91Mobile } from './phone.ts';
import { DLT_SMS_TEMPLATES, SMS_PROVIDER_ENDPOINTS } from './providers.ts';

export interface SmsMessage {
  to: string;
  otpCode?: string;
  text: string;
  templateCode: string;
}

export interface SmsSendResult {
  provider: string;
  messageId?: string;
}

export type SmsDriverImpl = (
  config: EdgeConfig,
  message: SmsMessage,
  logger: SafeLogger
) => Promise<SmsSendResult>;

export function isSmsConfigured(config: EdgeConfig): boolean {
  if (config.smsDriver === 'msg91') {
    return Boolean(
      config.msg91AuthKey && config.msg91OtpTemplateId && config.msg91SenderId
    );
  }
  return config.appEnv === 'development';
}

export const sendSmsViaDriver: SmsDriverImpl = async (
  config,
  message,
  logger
) => {
  if (
    config.appEnv === 'production' &&
    (config.smsDriver === 'demo' || config.smsDriver === 'console')
  ) {
    throw new Error(
      `SMS_DRIVER=${config.smsDriver} is prohibited when APP_ENV=production.`
    );
  }

  const normalizedMsg91 = toMsg91Mobile(message.to);
  if (!normalizedMsg91) {
    throw new Error('Invalid destination mobile number for Indian SMS.');
  }

  if (config.smsDriver === 'demo' || config.smsDriver === 'console') {
    logger.info(`SMS dispatched via ${config.smsDriver} driver (development)`, {
      to: maskPhone(message.to),
      templateCode: message.templateCode,
    });
    return {
      provider: config.smsDriver,
      messageId: `${config.smsDriver}-${Date.now()}`,
    };
  }

  if (config.smsDriver === 'msg91') {
    if (!config.msg91AuthKey || !config.msg91OtpTemplateId) {
      throw new Error('MSG91_AUTH_KEY or MSG91_OTP_TEMPLATE_ID is missing.');
    }

    const recipient: Record<string, string> = {
      mobiles: normalizedMsg91,
    };
    if (message.otpCode !== undefined) {
      recipient[config.msg91OtpVar] = message.otpCode;
    } else {
      recipient[config.msg91OtpVar] = message.text;
    }

    // DLT-registered template requires exact phrasing when provider renders text or logs locally
    void DLT_SMS_TEMPLATES;

    const payload = {
      template_id: config.msg91OtpTemplateId,
      recipients: [recipient],
    };

    const res = await fetch(SMS_PROVIDER_ENDPOINTS.msg91Flow, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        authkey: config.msg91AuthKey,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`MSG91 API error HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const json = (await res.json().catch(() => ({}))) as {
      type?: string;
      message?: string;
      request_id?: string;
    };
    if (json.type === 'error') {
      throw new Error(`MSG91 API rejected dispatch: ${json.message ?? 'error'}`);
    }

    return {
      provider: 'msg91',
      messageId: json.request_id ?? json.message,
    };
  }

  throw new Error(`Unsupported SMS_DRIVER: ${String(config.smsDriver)}`);
};
