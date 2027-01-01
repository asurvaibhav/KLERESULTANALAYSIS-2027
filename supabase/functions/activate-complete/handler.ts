import { z } from 'npm:zod@3.24.2';
import { sha256Hex } from '../_shared/crypto.ts';
import {
  extractRequestMeta,
  notifyAdmins,
  recordAuditLog,
  recordLoginEvent,
} from '../_shared/log.ts';
import { dispatchEmailWithOutbox } from '../_shared/outbox.ts';
import { validatePasswordPolicy } from '../_shared/passwordPolicy.ts';
import {
  assertMethod,
  EdgeAppError,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import { renderPasswordChangedEmail } from '../_shared/templates/passwordChanged.ts';

const activateCompleteSchema = z.object({
  activationToken: z.string().trim().min(32, 'Invalid activation session token.').max(256),
  email: z.string().trim().email('Valid institutional email is required.').max(190),
  temporaryPassword: z.string().min(1, 'Temporary password is required.').max(256),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

interface OnboardingTokenRow {
  id: number | string;
  user_id: string;
  token_purpose: string;
  expires_at: string;
  attempts: number;
  max_attempts: number;
  revoked_at: string | null;
  used_at: string | null;
}

interface ProfileRow {
  id: string;
  college_id: string | number | null;
  username: string;
  email: string;
  full_name: string;
  account_status: string;
  activation_expires_at: string | null;
}

export const handleActivateComplete = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const meta = extractRequestMeta(req);
    const body = await parseJsonBody(req, activateCompleteSchema);
    const admin = deps.clients.admin();
    const throwaway = deps.clients.throwaway();

    const tokenHash = await sha256Hex(body.activationToken);
    const { data: tokenRow } = await admin
      .from('onboarding_tokens')
      .select(
        'id, user_id, token_purpose, expires_at, attempts, max_attempts, revoked_at, used_at'
      )
      .eq('token_hash', tokenHash)
      .eq('token_purpose', 'ACTIVATION_SESSION')
      .maybeSingle<OnboardingTokenRow>();

    const now = deps.now();
    if (
      !tokenRow ||
      tokenRow.used_at !== null ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= now.getTime()
    ) {
      throw new EdgeAppError(
        400,
        'INVALID_ACTIVATION_TOKEN',
        'Activation verification session expired or invalid. Verify your mobile OTP again.'
      );
    }

    const { data: profile } = await admin
      .from('profiles')
      .select(
        'id, college_id, username, email, full_name, account_status, activation_expires_at'
      )
      .eq('id', tokenRow.user_id)
      .maybeSingle<ProfileRow>();

    if (!profile || profile.account_status !== 'invited') {
      throw new EdgeAppError(
        400,
        'ACCOUNT_INVALID',
        'Account is not pending activation.'
      );
    }

    if (
      profile.activation_expires_at &&
      new Date(profile.activation_expires_at).getTime() <= now.getTime()
    ) {
      throw new EdgeAppError(
        400,
        'ACTIVATION_EXPIRED',
        'Account activation validity window has expired.'
      );
    }

    const emailMatches =
      profile.email.trim().toLowerCase() === body.email.trim().toLowerCase();
    const { error: tempAuthErr } = emailMatches
      ? await throwaway.auth.signInWithPassword({
        email: profile.email,
        password: body.temporaryPassword,
      })
      : { error: { message: 'Email mismatch' } };

    if (!emailMatches || tempAuthErr) {
      const nextAttempts = (tokenRow.attempts ?? 0) + 1;
      const maxAtt = tokenRow.max_attempts || 5;
      const lockedNow = nextAttempts >= maxAtt;

      await admin
        .from('onboarding_tokens')
        .update({
          attempts: nextAttempts,
          ...(lockedNow ? { revoked_at: now.toISOString() } : {}),
        })
        .eq('id', tokenRow.id);

      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: body.email.trim().toLowerCase(),
        eventType: 'ACTIVATION_FAILED',
        method: 'PASSWORD',
        failureReason: lockedNow ? 'TOO_MANY_ATTEMPTS' : 'WRONG_PASSWORD',
        meta,
      });

      if (lockedNow) {
        const lockedUntilIso = new Date(
          now.getTime() + deps.config.loginLockMinutes * 60_000
        ).toISOString();
        await admin
          .from('profiles')
          .update({
            account_status: 'locked',
            locked_until: lockedUntilIso,
            failed_login_count: nextAttempts,
          })
          .eq('id', profile.id);

        const { data: roleRows } = await admin
          .from('user_roles')
          .select('roles!inner(role_code)')
          .eq('user_id', profile.id);
        const isCollegeAdmin = (roleRows ?? []).some(
          (r) =>
            (r as { roles?: { role_code?: string } }).roles?.role_code ===
            'COLLEGE_ADMIN'
        );

        await notifyAdmins(admin, {
          collegeId: profile.college_id,
          affectedUserId: profile.id,
          affectedIsCollegeAdmin: isCollegeAdmin,
          notificationType: 'account_locked',
          severity: 'warning',
          title: `Activation locked for ${profile.full_name}`,
          description: `${profile.full_name} entered incorrect temporary credentials ${nextAttempts} times during activation. Unlock or resend credentials to continue.`,
          entityType: 'profile',
          entityId: profile.id,
          route: `/users?highlightUserId=${profile.id}`,
          actionable: true,
        });

        throw new EdgeAppError(
          423,
          'ACTIVATION_LOCKED',
          'Too many failed activation attempts. Your account has been locked; contact your administrator.'
        );
      }

      throw new EdgeAppError(
        400,
        emailMatches ? 'INVALID_TEMP_PASSWORD' : 'EMAIL_MISMATCH',
        emailMatches
          ? 'Temporary password from email is incorrect.'
          : 'Email does not match this activation session.'
      );
    }

    await throwaway.auth.signOut?.().catch(() => null);

    const policy = validatePasswordPolicy({
      newPassword: body.newPassword,
      temporaryOrCurrentPassword: body.temporaryPassword,
      username: profile.username,
      email: profile.email,
    });
    if (!policy.valid) {
      throw new EdgeAppError(
        400,
        'WEAK_PASSWORD',
        policy.reason ?? 'Password does not satisfy security policy.'
      );
    }

    const { error: pwdErr } = await admin.auth.admin.updateUserById(profile.id, {
      password: body.newPassword,
    });
    if (pwdErr) {
      throw new EdgeAppError(
        500,
        'PASSWORD_UPDATE_FAILED',
        'Unable to set new password.'
      );
    }

    const nowIso = now.toISOString();
    await admin
      .from('profiles')
      .update({
        account_status: 'active',
        must_change_password: false,
        activated_at: nowIso,
        password_changed_at: nowIso,
        failed_login_count: 0,
        locked_until: null,
        last_login_at: nowIso,
      })
      .eq('id', profile.id);

    await admin
      .from('onboarding_tokens')
      .update({ used_at: nowIso })
      .eq('id', tokenRow.id);

    await admin
      .from('onboarding_tokens')
      .update({ revoked_at: nowIso })
      .eq('user_id', profile.id)
      .is('used_at', null)
      .is('revoked_at', null);

    await admin
      .from('otp_challenges')
      .update({ consumed_at: nowIso })
      .eq('user_id', profile.id)
      .is('consumed_at', null);

    const { data: sessionData, error: signInErr } =
      await throwaway.auth.signInWithPassword({
        email: profile.email,
        password: body.newPassword,
      });

    if (signInErr || !sessionData?.session) {
      throw new EdgeAppError(
        500,
        'SESSION_CREATION_FAILED',
        'Account activated, but automatic sign-in failed. Please sign in manually.'
      );
    }

    const callerClient = deps.clients.user(
      `Bearer ${sessionData.session.access_token}`
    );
    const { data: ctxData } = await callerClient.rpc<Record<string, unknown>>(
      'get_my_context'
    );
    const roles = Array.isArray(ctxData?.roles)
      ? (ctxData.roles as string[])
      : [];

    await recordLoginEvent(admin, {
      collegeId: profile.college_id,
      userId: profile.id,
      identifierAttempted: profile.email,
      eventType: 'ACTIVATION_COMPLETED',
      method: 'OTP_SMS',
      meta,
    });

    await recordLoginEvent(admin, {
      collegeId: profile.college_id,
      userId: profile.id,
      identifierAttempted: profile.email,
      eventType: 'LOGIN_SUCCESS',
      method: 'PASSWORD',
      meta,
    });

    await recordAuditLog(admin, {
      actorUserId: profile.id,
      actorName: profile.full_name,
      actorRole: roles[0] ?? 'FACULTY',
      actionCode: 'ACCOUNT_ACTIVATE',
      entityName: 'profiles',
      entityRecordId: profile.id,
      source: 'API',
      remarks: 'User completed mobile OTP activation and set personal password',
    });

    if (deps.config.emailDriver !== 'console') {
      const mail = renderPasswordChangedEmail({
        fullName: profile.full_name,
        appPublicUrl: deps.config.appPublicUrl,
        timestampIso: nowIso,
        reason: 'activated',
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
          affectedIsCollegeAdmin: roles.includes('COLLEGE_ADMIN'),
          to: profile.email,
          templateCode: 'password-changed',
          notificationType: 'ACCOUNT_ACTIVATED',
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
        }
      );
    }

    return jsonOk(req, deps.config, {
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      expires_in: sessionData.session.expires_in,
      user: ctxData ?? {
        id: profile.id,
        college_id: profile.college_id,
        username: profile.username,
        email: profile.email,
        full_name: profile.full_name,
        account_status: 'active',
        must_change_password: false,
        roles,
      },
    });
  }
);
