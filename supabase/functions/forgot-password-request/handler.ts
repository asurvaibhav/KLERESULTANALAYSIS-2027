import { z } from 'npm:zod@3.24.2';
import {
  extractRequestMeta,
  recordLoginEvent,
} from '../_shared/log.ts';
import { generateOtpCode, hmacOtpHash } from '../_shared/otp.ts';
import {
  dispatchEmailWithOutbox,
  dispatchSmsWithOutbox,
} from '../_shared/outbox.ts';
import { maskEmail, maskPhone, normalizeIndianPhone } from '../_shared/phone.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import {
  assertMethod,
  EdgeAppError,
  ensureMinElapsed,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import {
  renderOtpSmsText,
  renderPasswordResetOtpEmail,
} from '../_shared/templates/passwordResetOtp.ts';

const forgotRequestSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Enter your email, username, or mobile number.')
    .max(190),
  channel: z.enum(['EMAIL', 'SMS']).default('EMAIL'),
});

interface ResetProfileRow {
  id: string;
  college_id: string | number | null;
  username: string;
  email: string;
  phone: string | null;
  full_name: string;
  account_status: string;
}

export const handleForgotPasswordRequest = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const startedAt = Date.now();
    const meta = extractRequestMeta(req);
    const body = await parseJsonBody(req, forgotRequestSchema);
    const admin = deps.clients.admin();

    const identifierTrimmed = body.identifier.trim();
    const identifierLower = identifierTrimmed.toLowerCase();
    const normalizedPhone = normalizeIndianPhone(identifierTrimmed);

    // Rate limits: 5 per hour per identifier AND 5 per hour per IP (plus cooldown)
    const identifierKey = normalizedPhone ?? identifierLower;
    await enforceRateLimit(
      admin,
      `pwdreset:cooldown:${identifierKey}:${body.channel}`,
      1,
      deps.config.otpResendCooldownSec,
      `Please wait ${deps.config.otpResendCooldownSec} seconds before requesting another reset code.`
    );
    await enforceRateLimit(
      admin,
      `pwdreset:id:${identifierKey}`,
      deps.config.otpMaxSendsPerHour,
      3600,
      'Too many password reset requests for this identifier. Try again later.'
    );
    await enforceRateLimit(
      admin,
      `pwdreset:ip:${meta.ipAddress ?? 'unknown'}`,
      deps.config.otpMaxSendsPerHour,
      3600,
      'Too many password reset requests from this network. Try again later.'
    );

    let profile: ResetProfileRow | null = null;
    if (normalizedPhone) {
      const { data } = await admin
        .from('profiles')
        .select('id, college_id, username, email, phone, full_name, account_status')
        .eq('phone', normalizedPhone)
        .maybeSingle<ResetProfileRow>();
      profile = data ?? null;
    } else {
      const col = identifierLower.includes('@') ? 'email' : 'username';
      const { data } = await admin
        .from('profiles')
        .select('id, college_id, username, email, phone, full_name, account_status')
        .eq(col, identifierLower)
        .maybeSingle<ResetProfileRow>();
      profile = data ?? null;
    }

    const fallbackMasked =
      body.channel === 'SMS'
        ? maskPhone(normalizedPhone ?? '+919800000000')
        : maskEmail(
            identifierLower.includes('@')
              ? identifierLower
              : `${identifierLower}@klecollege.edu.in`
          );

    const eligible =
      Boolean(profile) &&
      profile!.account_status !== 'inactive' &&
      (body.channel === 'EMAIL' || Boolean(profile!.phone));

    if (!eligible || !profile) {
      const dummyCode = generateOtpCode(deps.config.otpLength);
      await hmacOtpHash(deps.config.otpHmacSecret, '0', dummyCode);
      await ensureMinElapsed(startedAt, 220);
      return jsonOk(
        req,
        deps.config,
        {
          challengeId: 0,
          channel: body.channel,
          maskedDestination: fallbackMasked,
          cooldownSec: deps.config.otpResendCooldownSec,
        },
        202
      );
    }

    const now = deps.now();
    await admin
      .from('otp_challenges')
      .update({ consumed_at: now.toISOString() })
      .eq('user_id', profile.id)
      .eq('purpose', 'PASSWORD_RESET')
      .is('consumed_at', null);

    const code = generateOtpCode(deps.config.otpLength);
    const expiresAtIso = new Date(
      now.getTime() + deps.config.otpTtlMin * 60_000
    ).toISOString();
    const maskedDestination =
      body.channel === 'SMS'
        ? maskPhone(profile.phone!)
        : maskEmail(profile.email);

    const { data: created, error: insertErr } = await admin
      .from('otp_challenges')
      .insert({
        user_id: profile.id,
        purpose: 'PASSWORD_RESET',
        channel: body.channel,
        destination_masked: maskedDestination,
        code_hash: 'PENDING',
        expires_at: expiresAtIso,
        attempts: 0,
        max_attempts: deps.config.otpMaxAttempts,
        resend_count: 0,
        last_sent_at: now.toISOString(),
        request_ip: meta.ipAddress,
      })
      .select('id')
      .single<{ id: number | string }>();

    if (insertErr || !created) {
      throw new EdgeAppError(
        500,
        'OTP_CREATION_FAILED',
        'Unable to create verification challenge.'
      );
    }

    const codeHash = await hmacOtpHash(
      deps.config.otpHmacSecret,
      created.id,
      code
    );
    await admin
      .from('otp_challenges')
      .update({ code_hash: codeHash })
      .eq('id', created.id);

    if (body.channel === 'SMS') {
      await dispatchSmsWithOutbox(
        {
          config: deps.config,
          adminClient: admin,
          logger: deps.logger,
          emailDriver: deps.emailDriver,
          smsDriver: deps.smsDriver,
        },
        {
          collegeId: profile.college_id,
          userId: profile.id,
          userName: profile.full_name,
          to: profile.phone!,
          otpCode: code,
          templateCode: 'password-reset-otp',
          notificationType: 'PASSWORD_RESET',
          subject: 'Password Reset OTP SMS',
          text: renderOtpSmsText(code, deps.config.otpTtlMin),
        }
      );
    } else {
      const rendered = renderPasswordResetOtpEmail({
        fullName: profile.full_name,
        code,
        ttlMin: deps.config.otpTtlMin,
      });
      await dispatchEmailWithOutbox(
        {
          config: deps.config,
          adminClient: admin,
          logger: deps.logger,
          emailDriver: deps.emailDriver,
          smsDriver: deps.smsDriver,
        },
        {
          collegeId: profile.college_id,
          userId: profile.id,
          userName: profile.full_name,
          to: profile.email,
          templateCode: 'password-reset-otp',
          notificationType: 'PASSWORD_RESET',
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        }
      );
    }

    await recordLoginEvent(admin, {
      collegeId: profile.college_id,
      userId: profile.id,
      identifierAttempted: identifierLower,
      eventType: 'PASSWORD_RESET_REQUESTED',
      method: body.channel === 'SMS' ? 'OTP_SMS' : 'OTP_EMAIL',
      meta,
    });

    await ensureMinElapsed(startedAt, 220);

    const showDemo =
      body.channel === 'SMS' &&
      deps.config.appEnv === 'development' &&
      deps.config.demoShowOtp &&
      deps.config.smsDriver === 'demo';

    return jsonOk(
      req,
      deps.config,
      {
        challengeId: created.id,
        channel: body.channel,
        maskedDestination,
        cooldownSec: deps.config.otpResendCooldownSec,
        ...(showDemo ? { demoCode: code } : {}),
      },
      202
    );
  }
);
