import { z } from 'npm:zod@3.24.2';
import { generateRandomTokenHex, sha256Hex } from '../_shared/crypto.ts';
import {
  extractRequestMeta,
  recordLoginEvent,
} from '../_shared/log.ts';
import { verifyOtpHmac } from '../_shared/otp.ts';
import { maskEmail } from '../_shared/phone.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';

const verifyOtpSchema = z.object({
  challengeId: z.union([z.number().int().nonnegative(), z.string().trim().min(1)]),
  code: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'Verification code must be 4 or 6 digits.'),
});

interface OtpChallengeRow {
  id: number | string;
  user_id: string | null;
  purpose: string;
  channel: string;
  destination_masked: string;
  code_hash: string;
  expires_at: string;
  attempts: number;
  max_attempts: number;
  verified_at: string | null;
  consumed_at: string | null;
}

interface ProfileRow {
  id: string;
  college_id: string | number | null;
  email: string;
  account_status: string;
  activation_expires_at: string | null;
}

export const handleActivateVerifyOtp = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const meta = extractRequestMeta(req);
    const body = await parseJsonBody(req, verifyOtpSchema);

    if (body.code.length !== deps.config.otpLength) {
      throw new EdgeAppError(
        400,
        'OTP_INVALID',
        `Verification code must be ${deps.config.otpLength} digits.`
      );
    }

    const admin = deps.clients.admin();
    await enforceRateLimit(
      admin,
      `act-verify:ip:${meta.ipAddress ?? 'unknown'}`,
      20,
      900,
      'Too many verification attempts. Try again later.'
    );

    if (body.challengeId === 0 || body.challengeId === '0') {
      throw new EdgeAppError(
        400,
        'OTP_INVALID',
        'Invalid or expired verification code.'
      );
    }

    const { data: challenge } = await admin
      .from('otp_challenges')
      .select(
        'id, user_id, purpose, channel, destination_masked, code_hash, expires_at, attempts, max_attempts, verified_at, consumed_at'
      )
      .eq('id', body.challengeId)
      .maybeSingle<OtpChallengeRow>();

    if (
      !challenge ||
      challenge.purpose !== 'ACTIVATION' ||
      challenge.consumed_at !== null ||
      challenge.verified_at !== null ||
      !challenge.user_id
    ) {
      throw new EdgeAppError(
        400,
        'OTP_INVALID',
        'Activation challenge is invalid, expired, or already used.'
      );
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('id, college_id, email, account_status, activation_expires_at')
      .eq('id', challenge.user_id)
      .maybeSingle<ProfileRow>();

    if (!profile || profile.account_status !== 'invited') {
      throw new EdgeAppError(
        400,
        'ACCOUNT_INVALID',
        'Account is not pending activation.'
      );
    }

    const now = deps.now();
    if (
      profile.activation_expires_at &&
      new Date(profile.activation_expires_at).getTime() <= now.getTime()
    ) {
      throw new EdgeAppError(
        400,
        'ACTIVATION_EXPIRED',
        'Activation link window has expired. Ask your administrator to resend credentials.'
      );
    }

    if (new Date(challenge.expires_at).getTime() <= now.getTime()) {
      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: challenge.destination_masked,
        eventType: 'OTP_FAILED',
        method: challenge.channel === 'EMAIL' ? 'OTP_EMAIL' : 'OTP_SMS',
        failureReason: 'OTP_EXPIRED',
        meta,
      });
      throw new EdgeAppError(
        400,
        'OTP_EXPIRED',
        'Verification code has expired. Request a new code.'
      );
    }

    if (challenge.attempts >= challenge.max_attempts) {
      throw new EdgeAppError(
        429,
        'TOO_MANY_ATTEMPTS',
        'Maximum verification attempts exceeded. Request a new code.'
      );
    }

    const matched = await verifyOtpHmac(
      deps.config.otpHmacSecret,
      challenge.id,
      body.code,
      challenge.code_hash
    );

    if (!matched) {
      const nextAttempts = challenge.attempts + 1;
      const exhausted = nextAttempts >= challenge.max_attempts;
      await admin
        .from('otp_challenges')
        .update({
          attempts: nextAttempts,
          ...(exhausted ? { consumed_at: now.toISOString() } : {}),
        })
        .eq('id', challenge.id);

      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: challenge.destination_masked,
        eventType: 'OTP_FAILED',
        method: challenge.channel === 'EMAIL' ? 'OTP_EMAIL' : 'OTP_SMS',
        failureReason: exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        meta,
      });

      const remaining = Math.max(0, challenge.max_attempts - nextAttempts);
      throw new EdgeAppError(
        exhausted ? 429 : 400,
        exhausted ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID',
        exhausted
          ? 'Too many incorrect codes. Request a new OTP.'
          : `Incorrect verification code. ${remaining} attempt(s) remaining.`
      );
    }

    const nowIso = now.toISOString();
    await admin
      .from('otp_challenges')
      .update({
        verified_at: nowIso,
        consumed_at: nowIso,
      })
      .eq('id', challenge.id);

    const activationToken = generateRandomTokenHex(32);
    const tokenHash = await sha256Hex(activationToken);
    const expiresInSec = 15 * 60;
    const tokenExpiresIso = new Date(now.getTime() + expiresInSec * 1000).toISOString();

    await admin.from('onboarding_tokens').insert({
      user_id: profile.id,
      token_hash: tokenHash,
      token_purpose: 'ACTIVATION_SESSION',
      expires_at: tokenExpiresIso,
      attempts: 0,
      max_attempts: 5,
    });

    await recordLoginEvent(admin, {
      collegeId: profile.college_id,
      userId: profile.id,
      identifierAttempted: challenge.destination_masked,
      eventType: 'OTP_VERIFIED',
      method: challenge.channel === 'EMAIL' ? 'OTP_EMAIL' : 'OTP_SMS',
      meta,
    });

    return jsonOk(req, deps.config, {
      activationToken,
      maskedEmail: maskEmail(profile.email),
      expiresInSec,
    });
  }
);
