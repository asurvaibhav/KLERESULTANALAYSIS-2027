import { getAppEnv } from '@/src/config/env';
import {
  clearSupabaseSession,
  fetchMyContextRpc,
  getSingleSupabaseClient,
  invokeEdgeFunction,
  mapPostgresError,
  mapSupabaseContextToAuthUser,
  syncSupabaseSession,
  type EdgeInvocationError,
} from '@/src/services/supabase/supabaseClient';
import type { AuthUser, RoleCode } from '@/src/types';

// Holds temporary password in memory only during mandatory password change after login
const pendingInitialPasswords = new Map<number, string>();

// Held strictly in memory for quick synchronous lookups within the active tab
let currentAuthUserCache: AuthUser | null = null;
let currentAccessTokenCache: string | null = null;

export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_LOCKED'
  | 'ACTIVATION_REQUIRED'
  | 'EMAIL_EXISTS'
  | 'PHONE_EXISTS'
  | 'WEAK_PASSWORD'
  | 'CODE_INVALID'
  | 'TOO_MANY_ATTEMPTS'
  | 'RATE_LIMITED'
  | 'FORBIDDEN';

export class AuthServiceError extends Error {
  public readonly code: AuthErrorCode;
  public readonly retryAfterSeconds?: number;
  public readonly attemptsRemaining?: number;

  constructor(
    code: AuthErrorCode,
    message: string,
    retryAfterSeconds?: number,
    attemptsRemaining?: number
  ) {
    super(message);
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.attemptsRemaining = attemptsRemaining;
  }
}

export interface StoredSession {
  token: string;
  userId: number;
  expiresAt: number;
  rememberMe: boolean;
  userSnapshot?: AuthUser;
}

export type LoginFlowResult =
  | {
      status: 'OK';
      user: AuthUser;
      token: string;
      directLoginFallback?: boolean;
    }
  | {
      status: 'OTP_REQUIRED';
      challengeId: number;
      channel: 'EMAIL' | 'SMS';
      maskedDestination: string;
      expiresInSec: number;
      resendCooldownSec: number;
      attemptsRemaining: number;
      demoCode?: string;
    }
  | {
      status: 'PASSWORD_CHANGE_REQUIRED';
      user: AuthUser;
      token: string;
      changePasswordToken: string;
      directLoginFallback?: boolean;
    };

export interface ForgotPasswordResponse {
  status: 'ACCEPTED';
  challengeId: number;
  channel: 'EMAIL' | 'SMS';
  maskedDestination: string;
  expiresInSec: number;
  resendCooldownSec: number;
  attemptsRemaining: number;
  message?: string;
  demoCode?: string;
}

export type SessionHydrationResult =
  | { user: AuthUser; token: string }
  | { profileMissing: true; email: string }
  | null;

function toAuthError(err: unknown): AuthServiceError {
  if (err instanceof AuthServiceError) return err;
  const e = err as EdgeInvocationError;
  const codeRaw = String(e?.code ?? '').toUpperCase();
  const status = e?.status ?? 0;
  const msg = e instanceof Error ? e.message : String(err ?? 'Authentication failed.');

  let mappedCode: AuthErrorCode = 'INVALID_CREDENTIALS';
  if (codeRaw === 'ACTIVATION_REQUIRED') mappedCode = 'ACTIVATION_REQUIRED';
  else if (codeRaw === 'ACCOUNT_LOCKED' || status === 423) mappedCode = 'ACCOUNT_LOCKED';
  else if (codeRaw === 'ACCOUNT_INACTIVE') mappedCode = 'ACCOUNT_INACTIVE';
  else if (codeRaw === 'EMAIL_EXISTS') mappedCode = 'EMAIL_EXISTS';
  else if (codeRaw === 'PHONE_EXISTS') mappedCode = 'PHONE_EXISTS';
  else if (codeRaw === 'WEAK_PASSWORD') mappedCode = 'WEAK_PASSWORD';
  else if (codeRaw === 'TOO_MANY_ATTEMPTS' || status === 429) mappedCode = 'TOO_MANY_ATTEMPTS';
  else if (codeRaw === 'RATE_LIMITED') mappedCode = 'RATE_LIMITED';
  else if (codeRaw === 'OTP_INVALID' || codeRaw === 'OTP_EXPIRED' || codeRaw === 'CODE_INVALID') {
    mappedCode = 'CODE_INVALID';
  } else if (codeRaw === 'FORBIDDEN' || status === 403) mappedCode = 'FORBIDDEN';

  return new AuthServiceError(
    mappedCode,
    msg,
    e?.retryAfterSeconds,
    e?.attemptsRemaining
  );
}

export function clearLoginLockForEmail(_email: string): void {
  // Server-authoritative locks live in public.profiles.locked_until
}

export function isEmailLocked(_email: string): boolean {
  return false;
}

export interface PublicConfigResponse {
  otpLength: number;
  demoOtp: boolean;
  setupAvailable: boolean;
}

export interface BootstrapSuperAdminPayload {
  setupCode: string;
  fullName: string;
  email: string;
  phone: string;
  password: string;
}

export interface BootstrapSuperAdminResponse {
  created: true;
  user: {
    id: string;
    username: string;
    email: string;
    fullName: string;
  };
}

export const authService = {
  async getPublicConfig(): Promise<PublicConfigResponse> {
    try {
      const data = await invokeEdgeFunction<{
        otpLength?: number;
        demoOtp?: boolean;
        setupAvailable?: boolean;
      }>('public-config', { method: 'GET', requiresAuth: false });
      return {
        otpLength: typeof data.otpLength === 'number' ? data.otpLength : 6,
        demoOtp: Boolean(data.demoOtp),
        setupAvailable: data.setupAvailable === true,
      };
    } catch {
      return { otpLength: 6, demoOtp: false, setupAvailable: false };
    }
  },

  async bootstrapSuperAdmin(
    payload: BootstrapSuperAdminPayload
  ): Promise<BootstrapSuperAdminResponse> {
    try {
      return await invokeEdgeFunction<BootstrapSuperAdminResponse>(
        'bootstrap-super-admin',
        {
          method: 'POST',
          requiresAuth: false,
          body: {
            setupCode: payload.setupCode.trim(),
            fullName: payload.fullName.trim(),
            email: payload.email.trim(),
            phone: payload.phone.trim(),
            password: payload.password,
          },
        }
      );
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async login(
    identifier: string,
    password: string,
    _rememberMe = false
  ): Promise<LoginFlowResult> {
    const cleanId = identifier.trim();
    try {
      const d = await invokeEdgeFunction<{
        access_token: string;
        refresh_token: string;
        expires_in?: number;
        user: Record<string, unknown>;
      }>('auth-login', {
        method: 'POST',
        body: { identifier: cleanId, password },
        requiresAuth: false,
      });

      await syncSupabaseSession(d.access_token, d.refresh_token);
      const mappedUser = mapSupabaseContextToAuthUser(d.user);
      currentAuthUserCache = mappedUser;
      currentAccessTokenCache = d.access_token;

      if (mappedUser.mustChangePassword) {
        pendingInitialPasswords.set(mappedUser.id, password);
        return {
          status: 'PASSWORD_CHANGE_REQUIRED',
          user: mappedUser,
          token: d.access_token,
          changePasswordToken: d.access_token,
        };
      }

      return { status: 'OK', user: mappedUser, token: d.access_token };
    } catch (err) {
      const edgeErr = err as EdgeInvocationError;
      const env = getAppEnv();

      // Explicit setup-only fallback when auth-login Edge Function is unreachable
      if (edgeErr?.isUnreachable && env.allowDirectLogin) {
        if (!cleanId.includes('@')) {
          throw new AuthServiceError(
            'INVALID_CREDENTIALS',
            'Direct sign-in fallback requires your email address (username lookup is unavailable until Edge Functions are deployed).'
          );
        }

        const client = getSingleSupabaseClient();
        const { data: authData, error: authErr } = await client.auth.signInWithPassword({
          email: cleanId,
          password,
        });
        if (authErr || !authData.session) {
          throw new AuthServiceError(
            'INVALID_CREDENTIALS',
            authErr?.message || 'Invalid email or password.'
          );
        }

        const ctx = await fetchMyContextRpc();
        if (!ctx || ctx.account_status !== 'active') {
          currentAuthUserCache = null;
          currentAccessTokenCache = null;
          throw new AuthServiceError(
            'ACCOUNT_INACTIVE',
            ctx
              ? `Your account status is "${String(ctx.account_status)}". Contact the Super Admin.`
              : 'Your account is not set up in the database yet. Run 03_bootstrap_super_admin.sql in Supabase SQL Editor.'
          );
        }

        const mappedUser = mapSupabaseContextToAuthUser(ctx);
        currentAuthUserCache = mappedUser;
        currentAccessTokenCache = authData.session.access_token;

        if (mappedUser.mustChangePassword) {
          pendingInitialPasswords.set(mappedUser.id, password);
          return {
            status: 'PASSWORD_CHANGE_REQUIRED',
            user: mappedUser,
            token: authData.session.access_token,
            changePasswordToken: authData.session.access_token,
            directLoginFallback: true,
          };
        }

        return {
          status: 'OK',
          user: mappedUser,
          token: authData.session.access_token,
          directLoginFallback: true,
        };
      }

      throw toAuthError(err);
    }
  },

  async verifyLoginOtp(
    challengeId: number,
    code: string,
    _rememberMe = false
  ): Promise<{ status: 'OK'; user: AuthUser; token: string }> {
    try {
      const d = await invokeEdgeFunction<{
        access_token: string;
        refresh_token: string;
        user: Record<string, unknown>;
      }>('auth-login-verify', {
        method: 'POST',
        body: { challengeId, code },
        requiresAuth: false,
      });
      await syncSupabaseSession(d.access_token, d.refresh_token);
      const user = mapSupabaseContextToAuthUser(d.user);
      currentAuthUserCache = user;
      currentAccessTokenCache = d.access_token;
      return { status: 'OK', user, token: d.access_token };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async setInitialPassword(payload: {
    token?: string;
    changePasswordToken?: string;
    newPassword: string;
    userId?: number;
    user?: AuthUser | null;
  }): Promise<{ user: AuthUser; token: string }> {
    try {
      const effectiveToken = payload.token ?? payload.changePasswordToken ?? '';
      const targetUser = payload.user ?? currentAuthUserCache;
      const currentPwd = targetUser ? pendingInitialPasswords.get(targetUser.id) : undefined;
      await invokeEdgeFunction('auth-change-password', {
        method: 'POST',
        body: {
          currentPassword: currentPwd ?? '',
          newPassword: payload.newPassword,
        },
        accessToken: effectiveToken || currentAccessTokenCache,
      });

      if (targetUser) {
        pendingInitialPasswords.delete(targetUser.id);
      }

      const ctx = await fetchMyContextRpc();
      const updatedUser = ctx
        ? mapSupabaseContextToAuthUser(ctx)
        : targetUser
          ? { ...targetUser, mustChangePassword: false }
          : null;

      if (!updatedUser) {
        throw new Error('Unable to refresh user profile after password change.');
      }

      currentAuthUserCache = updatedUser;
      return { user: updatedUser, token: effectiveToken || currentAccessTokenCache || '' };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async logout(): Promise<void> {
    try {
      if (currentAccessTokenCache) {
        await invokeEdgeFunction('auth-logout', {
          method: 'POST',
          accessToken: currentAccessTokenCache,
        }).catch(() => undefined);
      }
    } finally {
      pendingInitialPasswords.clear();
      currentAuthUserCache = null;
      currentAccessTokenCache = null;
      await clearSupabaseSession();
    }
  },

  getSessionSync(): { user: AuthUser; token: string } | null {
    if (currentAuthUserCache && currentAccessTokenCache) {
      return { user: currentAuthUserCache, token: currentAccessTokenCache };
    }
    return null;
  },

  async getSession(): Promise<SessionHydrationResult> {
    const client = getSingleSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) {
      currentAuthUserCache = null;
      currentAccessTokenCache = null;
      return null;
    }

    const token = data.session.access_token;
    const authEmail = data.session.user.email ?? '';

    try {
      const ctx = await fetchMyContextRpc();
      if (!ctx) {
        currentAuthUserCache = null;
        currentAccessTokenCache = null;
        return { profileMissing: true, email: authEmail };
      }

      const accountStatus = String(ctx.account_status ?? '');
      if (accountStatus && accountStatus !== 'active') {
        currentAuthUserCache = null;
        currentAccessTokenCache = null;
        return { profileMissing: true, email: authEmail };
      }

      const user = mapSupabaseContextToAuthUser(ctx);
      currentAuthUserCache = user;
      currentAccessTokenCache = token;
      return { user, token };
    } catch {
      currentAuthUserCache = null;
      currentAccessTokenCache = null;
      return { profileMissing: true, email: authEmail };
    }
  },

  async forgotPassword(
    identifier: string,
    channel: 'EMAIL' | 'SMS' = 'EMAIL'
  ): Promise<ForgotPasswordResponse> {
    try {
      const data = await invokeEdgeFunction<{
        challengeId: number;
        channel?: 'EMAIL' | 'SMS';
        maskedDestination: string;
        expiresInSec?: number;
        resendCooldownSec?: number;
        attemptsRemaining?: number;
        demoCode?: string;
      }>('forgot-password-request', {
        method: 'POST',
        body: { identifier: identifier.trim(), channel },
        requiresAuth: false,
      });

      return {
        status: 'ACCEPTED',
        challengeId: data.challengeId,
        channel: data.channel ?? channel,
        maskedDestination: data.maskedDestination,
        expiresInSec: data.expiresInSec ?? 600,
        resendCooldownSec: data.resendCooldownSec ?? 60,
        attemptsRemaining: data.attemptsRemaining ?? 5,
        message: 'If the account exists, a verification code has been sent.',
        demoCode: data.demoCode,
      };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async verifyForgotPasswordOtp(
    challengeId: number,
    code: string
  ): Promise<{ resetToken: string }> {
    try {
      return await invokeEdgeFunction<{ resetToken: string }>(
        'forgot-password-verify',
        {
          method: 'POST',
          body: { challengeId, code },
          requiresAuth: false,
        }
      );
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async resetPassword(
    resetToken: string,
    newPassword: string
  ): Promise<{ message: string }> {
    try {
      return await invokeEdgeFunction<{ message: string }>('forgot-password-reset', {
        method: 'POST',
        body: { resetToken, newPassword },
        requiresAuth: false,
      });
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async resendOtp(
    challengeId: number,
    opts?: { identifier?: string; channel?: 'EMAIL' | 'SMS'; purpose?: string }
  ): Promise<{
    challengeId: number;
    maskedDestination: string;
    resendCooldownSec: number;
    expiresInSec: number;
    attemptsRemaining?: number;
    demoCode?: string;
  }> {
    try {
      return await invokeEdgeFunction('forgot-password-request', {
        method: 'POST',
        body: {
          challengeId,
          identifier: opts?.identifier,
          channel: opts?.channel ?? 'EMAIL',
          purpose: opts?.purpose,
        },
        requiresAuth: false,
      });
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async activateRequestOtp(
    mobile: string,
    opts?: { email?: string; channel?: 'EMAIL' | 'SMS' }
  ): Promise<{
    challengeId: number;
    channel?: 'EMAIL' | 'SMS';
    maskedMobile: string;
    maskedDestination?: string;
    expiresInSec?: number;
    resendCooldownSec?: number;
    demoCode?: string;
  }> {
    try {
      const channel = opts?.channel ?? 'SMS';
      const payload: { mobile: string; email?: string; channel: 'EMAIL' | 'SMS' } = {
        mobile,
        channel,
      };
      if (opts?.email) {
        payload.email = opts.email.trim().toLowerCase();
      }
      const res = await invokeEdgeFunction<{
        challengeId: number;
        channel?: 'EMAIL' | 'SMS';
        maskedMobile?: string;
        maskedDestination?: string;
        expiresInSec?: number;
        resendCooldownSec?: number;
        demoCode?: string;
      }>('activate-request-otp', {
        method: 'POST',
        body: payload,
        requiresAuth: false,
      });
      const masked = res.maskedDestination ?? res.maskedMobile ?? '';
      return {
        ...res,
        channel: res.channel ?? channel,
        maskedMobile: res.maskedMobile ?? masked,
        maskedDestination: masked,
      };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async activateVerifyOtp(
    challengeId: number,
    code: string
  ): Promise<{
    activationToken: string;
    verificationToken?: string;
    maskedEmail?: string;
    email?: string;
    expiresInSec?: number;
  }> {
    try {
      const res = await invokeEdgeFunction<{
        activationToken?: string;
        verificationToken?: string;
        maskedEmail?: string;
        email?: string;
        expiresInSec?: number;
      }>('activate-verify-otp', {
        method: 'POST',
        body: { challengeId, code },
        requiresAuth: false,
      });
      const token = res.activationToken ?? res.verificationToken ?? '';
      return {
        ...res,
        activationToken: token,
        verificationToken: token,
      };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async activateComplete(payload: {
    activationToken?: string;
    verificationToken?: string;
    email: string;
    temporaryPassword?: string;
    tempPassword?: string;
    newPassword: string;
  }): Promise<{ user: AuthUser; token: string }> {
    try {
      const d = await invokeEdgeFunction<{
        access_token: string;
        refresh_token: string;
        user: Record<string, unknown>;
      }>('activate-complete', {
        method: 'POST',
        body: {
          activationToken: payload.activationToken ?? payload.verificationToken ?? '',
          email: payload.email,
          temporaryPassword: payload.temporaryPassword ?? payload.tempPassword ?? '',
          newPassword: payload.newPassword,
        },
        requiresAuth: false,
      });

      await syncSupabaseSession(d.access_token, d.refresh_token);
      const user = mapSupabaseContextToAuthUser(d.user);
      currentAuthUserCache = user;
      currentAccessTokenCache = d.access_token;
      return { user, token: d.access_token };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async changePassword(
    _userId: number,
    currentPassword: string,
    newPassword: string
  ): Promise<{ message: string }> {
    try {
      await invokeEdgeFunction('auth-change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      return { message: 'Your password has been updated securely.' };
    } catch (err) {
      throw toAuthError(err);
    }
  },

  async updateProfile(
    _userId: number,
    patch: {
      fullName?: string;
      email?: string;
      employeeCode?: string;
      designation?: string;
      department?: string;
      phone?: string;
      bannerPosition?: string;
      roles?: RoleCode[];
    }
  ): Promise<AuthUser> {
    const client = getSingleSupabaseClient();
    const { data: sessionData } = await client.auth.getSession();
    const uid = sessionData.session?.user.id;
    if (!uid) {
      throw new AuthServiceError('FORBIDDEN', 'You must be signed in to update your profile.');
    }

    const dbPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.fullName !== undefined) dbPatch.full_name = patch.fullName.trim();
    if (patch.email !== undefined) dbPatch.email = patch.email.trim();
    if (patch.employeeCode !== undefined) dbPatch.employee_code = patch.employeeCode.trim();
    if (patch.designation !== undefined) dbPatch.designation = patch.designation.trim();
    if (patch.department !== undefined) dbPatch.department = patch.department.trim();
    if (patch.phone !== undefined) dbPatch.phone = patch.phone.trim();
    if (patch.bannerPosition !== undefined) dbPatch.banner_position = patch.bannerPosition;

    const { data, error } = await client
      .from('profiles')
      .update(dbPatch)
      .eq('id', uid)
      .select();

    if (error) {
      throw mapPostgresError(error, 'Unable to update your profile.');
    }
    if (!data || data.length === 0) {
      throw new Error('You do not have access to this, or the record no longer exists');
    }

    const ctx = await fetchMyContextRpc();
    if (!ctx) {
      throw new Error('Unable to reload your profile after updating.');
    }
    const updated = mapSupabaseContextToAuthUser(ctx);
    currentAuthUserCache = updated;
    return updated;
  },
};
