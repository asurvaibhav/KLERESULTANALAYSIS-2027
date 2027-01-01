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

const resetCompleteSchema = z.object({
  resetToken: z.string().trim().min(32, 'Invalid or expired reset token.').max(256),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
});

interface ResetTokenRow {
  id: number | string;
  user_id: string;
  expires_at: string;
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
}

export const handleForgotPasswordReset = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const meta = extractRequestMeta(req);
    const body = await parseJsonBody(req, resetCompleteSchema);
    const admin = deps.clients.admin();
    const throwaway = deps.clients.throwaway();

    const tokenHash = await sha256Hex(body.resetToken);
    const { data: tokenRow } = await admin
      .from('onboarding_tokens')
      .select('id, user_id, expires_at, revoked_at, used_at')
      .eq('token_hash', tokenHash)
      .eq('token_purpose', 'PASSWORD_RESET')
      .maybeSingle<ResetTokenRow>();

    const now = deps.now();
    if (
      !tokenRow ||
      tokenRow.used_at !== null ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= now.getTime()
    ) {
      throw new EdgeAppError(
        400,
        'INVALID_RESET_TOKEN',
        'Password reset link or token is invalid or expired.'
      );
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('id, college_id, username, email, full_name, account_status')
      .eq('id', tokenRow.user_id)
      .maybeSingle<ProfileRow>();

    if (!profile || profile.account_status === 'inactive') {
      throw new EdgeAppError(403, 'ACCOUNT_INACTIVE', 'Account is inactive.');
    }

    const policy = validatePasswordPolicy({
      newPassword: body.newPassword,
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

    const { error: updateErr } = await admin.auth.admin.updateUserById(
      profile.id,
      { password: body.newPassword }
    );
    if (updateErr) {
      throw new EdgeAppError(
        500,
        'PASSWORD_RESET_FAILED',
        'Unable to reset password right now.'
      );
    }

    // Revoke all active Supabase Auth sessions globally
    const { data: tempSignIn } = await throwaway.auth.signInWithPassword({
      email: profile.email,
      password: body.newPassword,
    });
    if (tempSignIn?.session?.access_token) {
      await admin.auth.admin.signOut(tempSignIn.session.access_token, 'global');
    }

    const nowIso = now.toISOString();
    await admin
      .from('profiles')
      .update({
        password_changed_at: nowIso,
        must_change_password: false,
        failed_login_count: 0,
        locked_until: null,
        ...(profile.account_status === 'locked' ? { account_status: 'active' } : {}),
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

    const { data: roleRows } = await admin
      .from('user_roles')
      .select('roles!inner(role_code)')
      .eq('user_id', profile.id);
    const roles = (roleRows ?? [])
      .map((r) => (r as { roles?: { role_code?: string } }).roles?.role_code)
      .filter((r): r is string => Boolean(r));
    const isCollegeAdmin = roles.includes('COLLEGE_ADMIN');

    const mail = renderPasswordChangedEmail({
      fullName: profile.full_name,
      appPublicUrl: deps.config.appPublicUrl,
      timestampIso: nowIso,
      reason: 'reset',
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
        affectedIsCollegeAdmin: isCollegeAdmin,
        to: profile.email,
        templateCode: 'password-changed',
        notificationType: 'PASSWORD_RESET_COMPLETED',
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      }
    );

    await notifyAdmins(admin, {
      collegeId: profile.college_id,
      affectedUserId: profile.id,
      affectedIsCollegeAdmin: isCollegeAdmin,
      notificationType: 'password_reset_completed',
      severity: 'info',
      title: `Password reset completed: ${profile.full_name}`,
      description: `${profile.full_name} completed a self-service OTP password reset; all prior sessions were signed out.`,
      entityType: 'profile',
      entityId: profile.id,
      route: `/users?highlightUserId=${profile.id}`,
    });

    await recordLoginEvent(admin, {
      collegeId: profile.college_id,
      userId: profile.id,
      identifierAttempted: profile.email,
      eventType: 'PASSWORD_RESET_COMPLETED',
      method: 'PASSWORD',
      meta,
    });

    await recordAuditLog(admin, {
      actorUserId: profile.id,
      actorName: profile.full_name,
      actorRole: roles[0] ?? 'FACULTY',
      actionCode: 'PASSWORD_RESET',
      entityName: 'profiles',
      entityRecordId: profile.id,
      source: 'API',
      remarks: 'User completed forgot-password OTP reset and signed out all sessions',
    });

    return jsonOk(req, deps.config, { resetCompleted: true });
  }
);
