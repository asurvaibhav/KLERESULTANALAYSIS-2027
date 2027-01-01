import { z } from 'npm:zod@3.24.2';
import {
  extractRequestMeta,
  notifyAdmins,
  recordAuditLog,
  recordLoginEvent,
} from '../_shared/log.ts';
import { dispatchEmailWithOutbox } from '../_shared/outbox.ts';
import { enforceRateLimit } from '../_shared/rateLimit.ts';
import {
  assertMethod,
  EdgeAppError,
  ensureMinElapsed,
  jsonOk,
  parseJsonBody,
} from '../_shared/response.ts';
import { createEdgeHandler, type ResolvedEdgeDeps } from '../_shared/runtime.ts';
import { renderAccountLockedEmail } from '../_shared/templates/accountLocked.ts';

const loginBodySchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Username or email is required.')
    .max(190),
  password: z.string().min(1, 'Password is required.').max(256),
});

interface LoginProfileRow {
  id: string;
  college_id: string | number | null;
  username: string;
  email: string;
  phone: string | null;
  full_name: string;
  designation: string;
  department: string;
  employee_code: string | null;
  account_status: 'invited' | 'active' | 'inactive' | 'locked';
  must_change_password: boolean;
  failed_login_count: number;
  locked_until: string | null;
}

export const handleAuthLogin = createEdgeHandler(
  async (req: Request, deps: ResolvedEdgeDeps): Promise<Response> => {
    assertMethod(req, ['POST']);
    const startedAt = Date.now();
    const meta = extractRequestMeta(req);
    const body = await parseJsonBody(req, loginBodySchema);
    const admin = deps.clients.admin();
    const throwaway = deps.clients.throwaway();

    const identifierLower = body.identifier.trim().toLowerCase();

    await enforceRateLimit(
      admin,
      `login:ip:${meta.ipAddress ?? 'unknown'}`,
      30,
      900,
      'Too many sign-in attempts from this network. Please wait before trying again.'
    );

    const lookupColumn = identifierLower.includes('@') ? 'email' : 'username';
    const { data: profile } = await admin
      .from('profiles')
      .select(
        'id, college_id, username, email, phone, full_name, designation, department, employee_code, account_status, must_change_password, failed_login_count, locked_until'
      )
      .eq(lookupColumn, identifierLower)
      .maybeSingle<LoginProfileRow>();

    if (!profile) {
      // Equalize timing via dummy credential check
      await throwaway.auth
        .signInWithPassword({
          email: 'nonexistent-user@kle-invalid.local',
          password: body.password,
        })
        .catch(() => null);
      await recordLoginEvent(admin, {
        collegeId: null,
        userId: null,
        identifierAttempted: identifierLower,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'UNKNOWN_USER',
        meta,
      });
      await ensureMinElapsed(startedAt, 220);
      throw new EdgeAppError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid username/email or password.'
      );
    }

    const now = deps.now();
    const lockedUntilMs = profile.locked_until
      ? new Date(profile.locked_until).getTime()
      : 0;
    const isCurrentlyLocked =
      profile.account_status === 'locked' || lockedUntilMs > now.getTime();

    if (isCurrentlyLocked) {
      const retrySec =
        lockedUntilMs > now.getTime()
          ? Math.max(1, Math.ceil((lockedUntilMs - now.getTime()) / 1000))
          : deps.config.loginLockMinutes * 60;
      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: identifierLower,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'ACCOUNT_LOCKED',
        meta,
      });
      await ensureMinElapsed(startedAt, 220);
      throw new EdgeAppError(
        423,
        'ACCOUNT_LOCKED',
        `Account is temporarily locked. Try again in ${Math.ceil(retrySec / 60)} minute(s).`,
        { 'Retry-After': String(retrySec) }
      );
    }

    if (profile.account_status === 'inactive') {
      await throwaway.auth
        .signInWithPassword({
          email: 'inactive-user@kle-invalid.local',
          password: body.password,
        })
        .catch(() => null);
      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: identifierLower,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'ACCOUNT_INACTIVE',
        meta,
      });
      await ensureMinElapsed(startedAt, 220);
      throw new EdgeAppError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid username/email or password.'
      );
    }

    const { data: authData, error: authErr } =
      await throwaway.auth.signInWithPassword({
        email: profile.email,
        password: body.password,
      });

    if (authErr || !authData?.session || !authData?.user) {
      deps.logger.warn('auth-login signInWithPassword failed', {
        email: profile.email,
        reason: authErr?.message ?? 'no_session',
      });
      const nextFailures = (profile.failed_login_count ?? 0) + 1;
      const shouldLock = nextFailures >= deps.config.loginMaxFailures;

      if (shouldLock) {
        const lockedUntil = new Date(
          now.getTime() + deps.config.loginLockMinutes * 60_000
        ).toISOString();

        await admin
          .from('profiles')
          .update({
            failed_login_count: nextFailures,
            account_status: 'locked',
            locked_until: lockedUntil,
          })
          .eq('id', profile.id);

        await recordLoginEvent(admin, {
          collegeId: profile.college_id,
          userId: profile.id,
          identifierAttempted: identifierLower,
          eventType: 'ACCOUNT_LOCKED',
          method: 'PASSWORD',
          failureReason: 'ACCOUNT_LOCKED',
          meta,
        });

        const { data: roleRows } = await admin
          .from('user_roles')
          .select('roles!inner(role_code)')
          .eq('user_id', profile.id);
        const isCollegeAdmin = (roleRows ?? []).some(
          (r) =>
            (r as { roles?: { role_code?: string } }).roles?.role_code ===
            'COLLEGE_ADMIN'
        );

        if (deps.config.emailDriver !== 'console') {
          const lockedEmail = renderAccountLockedEmail({
            fullName: profile.full_name,
            lockMinutes: deps.config.loginLockMinutes,
            lockedUntilIso: lockedUntil,
            appPublicUrl: deps.config.appPublicUrl,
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
              templateCode: 'account-locked',
              notificationType: 'ACCOUNT_LOCKED',
              subject: lockedEmail.subject,
              html: lockedEmail.html,
              text: lockedEmail.text,
            }
          );
        }

        await notifyAdmins(admin, {
          collegeId: profile.college_id,
          affectedUserId: profile.id,
          affectedIsCollegeAdmin: isCollegeAdmin,
          notificationType: 'account_locked',
          severity: 'warning',
          title: `Account locked: ${profile.full_name}`,
          description: `${profile.full_name} reached ${nextFailures} failed sign-in attempts and was locked for ${deps.config.loginLockMinutes} minutes.`,
          entityType: 'profile',
          entityId: profile.id,
          route: `/users?highlightUserId=${profile.id}`,
          actionable: true,
        });

        await ensureMinElapsed(startedAt, 220);
        throw new EdgeAppError(
          423,
          'ACCOUNT_LOCKED',
          `Too many failed attempts. Account locked for ${deps.config.loginLockMinutes} minutes.`,
          { 'Retry-After': String(deps.config.loginLockMinutes * 60) }
        );
      }

      await admin
        .from('profiles')
        .update({ failed_login_count: nextFailures })
        .eq('id', profile.id);

      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: identifierLower,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'WRONG_PASSWORD',
        meta,
      });

      await ensureMinElapsed(startedAt, 220);
      throw new EdgeAppError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid username/email or password.'
      );
    }

    // Password was correct; reject invited users before issuing any session
    if (profile.account_status === 'invited') {
      await throwaway.auth.signOut?.().catch(() => null);
      await recordLoginEvent(admin, {
        collegeId: profile.college_id,
        userId: profile.id,
        identifierAttempted: identifierLower,
        eventType: 'LOGIN_FAILURE',
        method: 'PASSWORD',
        failureReason: 'ACTIVATION_REQUIRED',
        meta,
      });
      await ensureMinElapsed(startedAt, 220);
      throw new EdgeAppError(
        403,
        'ACTIVATION_REQUIRED',
        'Your account requires activation via mobile OTP before you can sign in.'
      );
    }

    const nowIso = now.toISOString();
    await admin
      .from('profiles')
      .update({
        failed_login_count: 0,
        locked_until: null,
        last_login_at: nowIso,
      })
      .eq('id', profile.id);

    const callerClient = deps.clients.user(
      `Bearer ${authData.session.access_token}`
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
      identifierAttempted: identifierLower,
      eventType: 'LOGIN_SUCCESS',
      method: 'PASSWORD',
      meta,
    });

    await recordAuditLog(admin, {
      actorUserId: profile.id,
      actorName: profile.full_name,
      actorRole: roles[0] ?? 'FACULTY',
      actionCode: 'USER_LOGIN',
      entityName: 'profiles',
      entityRecordId: profile.id,
      source: 'API',
      remarks: 'User signed in via Edge Function',
    });

    await ensureMinElapsed(startedAt, 220);
    return jsonOk(req, deps.config, {
      access_token: authData.session.access_token,
      refresh_token: authData.session.refresh_token,
      expires_in: authData.session.expires_in,
      user: ctxData ?? {
        id: profile.id,
        college_id: profile.college_id,
        username: profile.username,
        email: profile.email,
        full_name: profile.full_name,
        account_status: profile.account_status,
        must_change_password: profile.must_change_password,
        roles,
      },
    });
  }
);
