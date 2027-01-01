import { z } from 'npm:zod@3.24.2';
import {
  extractRequestMeta,
  recordLoginEvent,
} from '../_shared/log.ts';
import { generateOtpCode, hmacOtpHash } from '../_shared/otp.ts';
import { dispatchEmailWithOutbox, dispatchSmsWithOutbox } from '../_shared/outbox.ts';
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
  renderActivationOtpEmail,
  renderOtpSmsText,
} from '../_shared/templates/passwordResetOtp.ts';

const requestOtpSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Enter a valid registered email address.')
    .max(160)
    .optional(),
  mobile: z.string().trim().min(1, 'Registered mobile number is required.').max(25),
  channel: z.enum(['EMAIL', 'SMS']).default('SMS'),
});

interface InvitedProfileRow {
  id: string;
  college_id: string | number | null;
  full_name: string;
  email: string;
  phone: string | null;
  account_status: string;
  activation_expires_at: string | null;
}

export const handleActivateRequestOtp = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const startedAt = Date.now();
    const meta = extractRequestMeta(req);
    const body = await parseJsonBody(req, requestOtpSchema);

    const normalizedMobile = normalizeIndianPhone(body.mobile);
    if (!normalizedMobile) {
      throw new EdgeAppError(
        400,
        'VALIDATION_ERROR',
        'Enter a valid 10-digit Indian mobile number (+91).'
      );
    }

    const normalizedEmail = body.email ? body.email.trim().toLowerCase() : null;
    const channel = body.channel;
    if (channel === 'EMAIL' && !normalizedEmail) {
      throw new EdgeAppError(
        400,
        'VALIDATION_ERROR',
        'Enter your registered email address to receive the OTP by email.'
      );
    }

    const admin = deps.clients.admin();
    const maskedMobile = maskPhone(normalizedMobile);
    const maskedEmail = normalizedEmail ? maskEmail(normalizedEmail) : '';
    const maskedDestination = channel === 'EMAIL' ? maskedEmail : maskedMobile;
    const rateKeyTarget = channel === 'EMAIL' && normalizedEmail ? normalizedEmail : normalizedMobile;

    // 1. Cooldown (default 60s)
    await enforceRateLimit(
      admin,
      `act-otp:cooldown:${channel}:${rateKeyTarget}`,
      1,
      deps.config.otpResendCooldownSec,
      `Please wait ${deps.config.otpResendCooldownSec} seconds before requesting another OTP.`
    );

    // 2. Hourly cap per target (default 5/hr)
    await enforceRateLimit(
      admin,
      `act-otp:target:${channel}:${rateKeyTarget}`,
      deps.config.otpMaxSendsPerHour,
      3600,
      'Too many activation OTP requests. Try again later.'
    );

    // 3. Hourly cap per IP (10/hr)
    await enforceRateLimit(
      admin,
      `act-otp:ip:${meta.ipAddress ?? 'unknown'}`,
      10,
      3600,
      'Too many activation OTP requests from this network. Try again later.'
    );

    let profileQuery = admin
      .from('profiles')
      .select(
        'id, college_id, full_name, email, phone, account_status, activation_expires_at'
      )
      .eq('phone', normalizedMobile)
      .eq('account_status', 'invited');

    if (normalizedEmail) {
      profileQuery = profileQuery.eq('email', normalizedEmail);
    }

    const { data: profile } = await profileQuery.maybeSingle<InvitedProfileRow>();

    const now = deps.now();
    const notExpired =
      !profile?.activation_expires_at ||
      new Date(profile.activation_expires_at).getTime() > now.getTime();

    if (!profile || !notExpired) {
      // Do equivalent cryptographic work so response timing does not reveal non-existence
      const dummyCode = generateOtpCode(deps.config.otpLength);
      await hmacOtpHash(deps.config.otpHmacSecret, '0', dummyCode);
      await ensureMinElapsed(startedAt, 220);
      return jsonOk(
        req,
        deps.config,
        { challengeId: 0, channel, maskedDestination, maskedMobile },
        202
      );
    }

    // One open challenge per user: consume any prior unconsumed ACTIVATION challenges
    await admin
      .from('otp_challenges')
      .update({ consumed_at: now.toISOString() })
      .eq('user_id', profile.id)
      .eq('purpose', 'ACTIVATION')
      .is('consumed_at', null);

    const code = generateOtpCode(deps.config.otpLength);
    const expiresAtIso = new Date(
      now.getTime() + deps.config.otpTtlMin * 60_000
    ).toISOString();

    const { data: created, error: insertErr } = await admin
      .from('otp_challenges')
      .insert({
        user_id: profile.id,
        purpose: 'ACTIVATION',
        channel,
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
        'Unable to create activation OTP challenge.'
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

    if (channel === 'EMAIL') {
      if (deps.config.emailDriver !== 'console') {
        const emailTpl = renderActivationOtpEmail({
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
            templateCode: 'activation-otp',
            notificationType: 'ACTIVATION_OTP',
            subject: emailTpl.subject,
            html: emailTpl.html,
            text: emailTpl.text,
          }
        );
      }
    } else {
      const smsText = renderOtpSmsText(code, deps.config.otpTtlMin);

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
          to: normalizedMobile,
          otpCode: code,
          templateCode: 'activation-otp',
          notificationType: 'ACTIVATION_OTP',
          subject: 'Account Activation OTP SMS',
          text: smsText,
        }
      );
    }

    await recordLoginEvent(admin, {
      collegeId: profile.college_id,
      userId: profile.id,
      identifierAttempted: maskedDestination,
      eventType: 'OTP_SENT',
      method: channel === 'EMAIL' ? 'OTP_EMAIL' : 'OTP_SMS',
      meta,
    });

    await ensureMinElapsed(startedAt, 220);

    const showDemo =
      deps.config.appEnv === 'development' &&
      deps.config.demoShowOtp &&
      ((channel === 'SMS' && deps.config.smsDriver === 'demo') ||
        (channel === 'EMAIL' && deps.config.emailDriver === 'console'));

    return jsonOk(
      req,
      deps.config,
      {
        challengeId: created.id,
        channel,
        maskedDestination,
        maskedMobile,
        ...(showDemo ? { demoCode: code } : {}),
      },
      202
    );
  }
);
