import { z } from 'npm:zod@3.24.2';
import { BLOCKED_SMTP_PORTS, DEFAULT_SMTP_CONNECT_TIMEOUT_MS } from './providers.ts';

export type AppEnv = 'development' | 'production';
export type EmailDriver = 'resend' | 'brevo' | 'smtp' | 'console';
export type SmsDriver = 'msg91' | 'demo' | 'console';

export interface EdgeConfig {
  supabaseUrl: string;
  publishableKey: string;
  secretKey: string;
  appPublicUrl: string;
  allowedOrigins: string[];
  appEnv: AppEnv;
  otpHmacSecret: string;
  otpLength: 4 | 6;
  otpTtlMin: number;
  otpMaxAttempts: number;
  otpResendCooldownSec: number;
  otpMaxSendsPerHour: number;
  activationTtlHours: number;
  loginMaxFailures: number;
  loginLockMinutes: number;
  emailDriver: EmailDriver;
  mailFrom: string;
  mailReplyTo: string;
  resendApiKey: string;
  brevoApiKey: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  smtpTimeoutMs: number;
  smsDriver: SmsDriver;
  msg91AuthKey: string;
  msg91OtpTemplateId: string;
  msg91OtpVar: string;
  msg91SenderId: string;
  demoShowOtp: boolean;
  cronSecret: string;
  setupCode: string;
}

export type EnvGetter = (key: string) => string | undefined;

const defaultGetEnv: EnvGetter = (key: string) => {
  if (typeof Deno !== 'undefined' && Deno.env) {
    return Deno.env.get(key);
  }
  return undefined;
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseAppEnv(raw: string | undefined): AppEnv {
  return raw?.trim().toLowerCase() === 'production' ? 'production' : 'development';
}

function parseOtpLength(raw: string | undefined): 4 | 6 {
  return raw?.trim() === '4' ? 4 : 6;
}

function parseEmailDriver(raw: string | undefined): EmailDriver {
  const v = raw?.trim().toLowerCase();
  if (v === 'resend' || v === 'brevo' || v === 'smtp' || v === 'console') return v;
  return 'console';
}

function parseSmsDriver(raw: string | undefined): SmsDriver {
  const v = raw?.trim().toLowerCase();
  if (v === 'msg91' || v === 'demo' || v === 'console') return v;
  return 'demo';
}

function parseBoolean(raw: string | undefined, fallback = false): boolean {
  if (!raw) return fallback;
  const lower = raw.trim().toLowerCase();
  return lower === 'true' || lower === '1' || lower === 'yes';
}

export function loadConfig(getEnv: EnvGetter = defaultGetEnv): EdgeConfig {
  const supabaseUrl = (getEnv('SUPABASE_URL') ?? '').trim();
  const publishableKey = (
    getEnv('SUPABASE_ANON_KEY') ||
    getEnv('SUPABASE_PUBLISHABLE_KEY') ||
    ''
  ).trim();
  const secretKey = (
    getEnv('SUPABASE_SECRET_KEY') ??
    getEnv('SUPABASE_SERVICE_ROLE_KEY') ??
    ''
  ).trim();

  const appEnv = parseAppEnv(getEnv('APP_ENV'));
  const emailDriver = parseEmailDriver(getEnv('EMAIL_DRIVER'));
  const smsDriver = parseSmsDriver(getEnv('SMS_DRIVER'));

  const DEFAULT_ALLOWED_ORIGINS = [
    'https://kleres2027.vercel.app',
    'https://kleresultanalysis-2027.vercel.app',
  ];
  const envAllowedOrigins = (getEnv('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedOrigins = Array.from(
    new Set([...DEFAULT_ALLOWED_ORIGINS, ...envAllowedOrigins])
  );

  const appPublicUrl = (getEnv('APP_PUBLIC_URL') ?? 'http://localhost:3000')
    .trim()
    .replace(/\/+$/, '');

  const demoShowOtp =
    appEnv === 'development' &&
    (getEnv('DEMO_SHOW_OTP') ?? 'false').trim().toLowerCase() === 'true';

  return {
    supabaseUrl,
    publishableKey,
    secretKey,
    appPublicUrl,
    allowedOrigins,
    appEnv,
    otpHmacSecret: (getEnv('OTP_HMAC_SECRET') ?? '').trim(),
    otpLength: parseOtpLength(getEnv('OTP_LENGTH')),
    otpTtlMin: parsePositiveInt(getEnv('OTP_TTL_MIN'), 10),
    otpMaxAttempts: parsePositiveInt(getEnv('OTP_MAX_ATTEMPTS'), 5),
    otpResendCooldownSec: parsePositiveInt(getEnv('OTP_RESEND_COOLDOWN_SEC'), 60),
    otpMaxSendsPerHour: parsePositiveInt(getEnv('OTP_MAX_SENDS_PER_HOUR'), 5),
    activationTtlHours: parsePositiveInt(getEnv('ACTIVATION_TTL_HOURS'), 72),
    loginMaxFailures: parsePositiveInt(getEnv('LOGIN_MAX_FAILURES'), 5),
    loginLockMinutes: parsePositiveInt(getEnv('LOGIN_LOCK_MINUTES'), 15),
    emailDriver,
    mailFrom: (
      getEnv('MAIL_FROM') ?? 'KLE College Result System <noreply@klecollege.edu.in>'
    ).trim(),
    mailReplyTo: (getEnv('MAIL_REPLY_TO') ?? '').trim(),
    resendApiKey: (getEnv('RESEND_API_KEY') ?? '').trim(),
    brevoApiKey: (getEnv('BREVO_API_KEY') ?? '').trim(),
    smtpHost: (getEnv('SMTP_HOST') ?? '').trim(),
    smtpPort: parsePositiveInt(getEnv('SMTP_PORT'), 2587),
    smtpSecure: parseBoolean(getEnv('SMTP_SECURE'), false),
    smtpUser: (getEnv('SMTP_USER') ?? '').trim(),
    smtpPass: (getEnv('SMTP_PASS') ?? '').trim(),
    smtpTimeoutMs: parsePositiveInt(getEnv('SMTP_TIMEOUT_MS'), DEFAULT_SMTP_CONNECT_TIMEOUT_MS),
    smsDriver,
    msg91AuthKey: (getEnv('MSG91_AUTH_KEY') ?? '').trim(),
    msg91OtpTemplateId: (getEnv('MSG91_OTP_TEMPLATE_ID') ?? '').trim(),
    msg91OtpVar: (getEnv('MSG91_OTP_VAR') ?? 'OTP').trim() || 'OTP',
    msg91SenderId: (getEnv('MSG91_SENDER_ID') ?? 'KLECOL').trim(),
    demoShowOtp,
    cronSecret: (getEnv('CRON_SECRET') ?? '').trim(),
    setupCode: (getEnv('SETUP_CODE') ?? '').trim(),
  };
}

const emailValidationSchema = z.object({
  emailDriver: z.enum(['resend', 'brevo', 'smtp', 'console']),
  mailFrom: z.string().min(3, 'MAIL_FROM must be configured with a valid email or display name.'),
  mailReplyTo: z.string().optional(),
  resendApiKey: z.string().optional(),
  brevoApiKey: z.string().optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.number().int().positive().optional(),
  smtpSecure: z.boolean().optional(),
  smtpUser: z.string().optional(),
  smtpPass: z.string().optional(),
  appEnv: z.enum(['development', 'production']),
}).superRefine((data, ctx) => {
  if (data.emailDriver === 'console' && data.appEnv === 'production') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'EMAIL_DRIVER=console is prohibited when APP_ENV=production.',
      path: ['emailDriver'],
    });
  }

  if (data.emailDriver === 'resend') {
    if (!data.resendApiKey || data.resendApiKey.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'RESEND_API_KEY is required when EMAIL_DRIVER=resend.',
        path: ['resendApiKey'],
      });
    }
  }

  if (data.emailDriver === 'brevo') {
    if (!data.brevoApiKey || data.brevoApiKey.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'BREVO_API_KEY is required when EMAIL_DRIVER=brevo.',
        path: ['brevoApiKey'],
      });
    }
  }

  if (data.emailDriver === 'smtp') {
    if (!data.smtpHost) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'SMTP_HOST is required when EMAIL_DRIVER=smtp.',
        path: ['smtpHost'],
      });
    }
    const port = data.smtpPort ?? 2587;
    if ((BLOCKED_SMTP_PORTS as readonly number[]).includes(port)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `SMTP port ${port} is blocked by Supabase Edge Functions. Ports 25, 465, and 587 cannot make outbound connections. Use an alternative port like 2587 (Amazon SES) or 2525 (SendGrid/Mailgun), or switch to an HTTPS email driver (EMAIL_DRIVER=resend or brevo).`,
        path: ['smtpPort'],
      });
    }
    if (!data.smtpUser) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'SMTP_USER is required when EMAIL_DRIVER=smtp.',
        path: ['smtpUser'],
      });
    }
    if (!data.smtpPass) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'SMTP_PASS is required when EMAIL_DRIVER=smtp.',
        path: ['smtpPass'],
      });
    }
  }
});

export function validateEmailConfig(cfg: EdgeConfig): { valid: boolean; errors: string[] } {
  const result = emailValidationSchema.safeParse({
    emailDriver: cfg.emailDriver,
    mailFrom: cfg.mailFrom,
    mailReplyTo: cfg.mailReplyTo,
    resendApiKey: cfg.resendApiKey,
    brevoApiKey: cfg.brevoApiKey,
    smtpHost: cfg.smtpHost,
    smtpPort: cfg.smtpPort,
    smtpSecure: cfg.smtpSecure,
    smtpUser: cfg.smtpUser,
    smtpPass: cfg.smtpPass,
    appEnv: cfg.appEnv,
  });

  if (result.success) {
    return { valid: true, errors: [] };
  }

  const errors = result.error.errors.map((e) => e.message);
  return { valid: false, errors };
}

export function assertValidRuntimeConfig(cfg: EdgeConfig): void {
  if (!cfg.supabaseUrl || !cfg.publishableKey || !cfg.secretKey) {
    throw new Error('Missing Supabase runtime configuration (SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY).');
  }
  if (!cfg.otpHmacSecret || cfg.otpHmacSecret.length < 16) {
    throw new Error('OTP_HMAC_SECRET must be configured with a strong random secret (minimum 16 characters; recommend 64-char hex).');
  }
  if (cfg.appEnv === 'production' && (cfg.smsDriver === 'demo' || cfg.smsDriver === 'console')) {
    throw new Error(`SMS_DRIVER=${cfg.smsDriver} is prohibited in production.`);
  }

  const emailCheck = validateEmailConfig(cfg);
  if (!emailCheck.valid) {
    throw new Error(`Invalid email configuration: ${emailCheck.errors.join('; ')}`);
  }
}

export function maskConfiguredEmail(rawFrom: string): string {
  const match = rawFrom.match(/<([^>]+)>/);
  const email = (match?.[1] ?? rawFrom).trim();
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, Math.min(2, local.length))}***@${domain}`;
}
