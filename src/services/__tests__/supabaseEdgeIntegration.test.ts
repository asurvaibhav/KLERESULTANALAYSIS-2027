// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, communicationService } from '@/src/services';
import { authService } from '@/src/services/authService';
import {
  getEdgeFunctionsBaseUrl,
  getRestApiBaseUrl,
  getSupabaseUrl,
  isSupabaseConfigured,
  registerUuidMapping,
} from '@/src/services/supabase/supabaseClient';
import * as supabaseClientModule from '@/src/services/supabase/supabaseClient';
import type { AuthUser } from '@/src/types';

function makeJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getHeader(init: RequestInit | undefined, key: string): string | undefined {
  if (!init?.headers) return undefined;
  if (init.headers instanceof Headers) {
    return init.headers.get(key) ?? undefined;
  }
  const record = init.headers as Record<string, string>;
  return record[key];
}

const TEST_USER_UUID = '11111111-1111-4111-8111-111111111111';

const SUPER_ADMIN_ACTOR: AuthUser = {
  id: 1,
  authId: '00000000-0000-4000-8000-000000000001',
  collegeId: 1,
  username: 'principal.kle',
  email: 'principal@kle.edu',
  fullName: 'Dr. Ramesh Kulkarni',
  designation: 'Principal',
  department: 'Administration',
  employeeCode: 'KLE-SA-001',
  accountStatus: 'active',
  mustChangePassword: false,
  roles: ['SUPER_ADMIN'],
  effectiveRoles: ['SUPER_ADMIN'],
  permissions: [
    'USERS_CREATE',
    'USERS_VIEW',
    'COMMS_VIEW',
    'COMMS_TEST',
    'COMMS_RETRY',
    'CREDENTIALS_RESEND',
  ],
  scopes: [],
  lastLoginAt: null,
};

describe('Supabase Edge Function integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://acttbjfshiidjowbmzvb.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_test_key_1234567890');
    vi.stubEnv('VITE_API_BASE_URL', 'https://acttbjfshiidjowbmzvb.supabase.co/rest/v1/');
    vi.spyOn(supabaseClientModule, 'syncSupabaseSession').mockResolvedValue();
    vi.spyOn(supabaseClientModule, 'fetchMyContextRpc').mockResolvedValue({
      user_id: TEST_USER_UUID,
      username: 'faculty.bca',
      email: 'faculty@kle.edu',
      full_name: 'Prof. Asha Nair',
      roles: ['FACULTY'],
      account_status: 'active',
      must_change_password: false,
      course_ids: [1],
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('derives Supabase URLs dynamically from import.meta.env', () => {
    expect(isSupabaseConfigured()).toBe(true);
    expect(getSupabaseUrl()).toBe('https://acttbjfshiidjowbmzvb.supabase.co');
    expect(getEdgeFunctionsBaseUrl()).toBe(
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1'
    );
    expect(getRestApiBaseUrl()).toBe('https://acttbjfshiidjowbmzvb.supabase.co/rest/v1');
  });

  it('routes authService.getPublicConfig, login (initial password required), setInitialPassword, and logout to Edge Functions without cookies', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/functions/v1/public-config')) {
          return makeJsonResponse({
            success: true,
            data: { otpLength: 6, demoOtp: false, setupAvailable: false },
          });
        }
        if (url.endsWith('/functions/v1/auth-login')) {
          return makeJsonResponse({
            success: true,
            data: {
              access_token: 'jwt-access-123',
              refresh_token: 'jwt-refresh-456',
              expires_in: 3600,
              user: {
                user_id: TEST_USER_UUID,
                username: 'faculty.bca',
                email: 'faculty@kle.edu',
                full_name: 'Prof. Asha Nair',
                roles: ['FACULTY'],
                account_status: 'active',
                must_change_password: true,
                course_ids: [1],
              },
            },
          });
        }
        if (url.endsWith('/functions/v1/auth-change-password')) {
          return makeJsonResponse({
            success: true,
            data: { passwordUpdated: true },
          });
        }
        if (url.endsWith('/functions/v1/auth-logout')) {
          return makeJsonResponse({
            success: true,
            data: { signedOut: true },
          });
        }
        return makeJsonResponse({ success: false, error: { message: 'Unexpected URL' } }, 404);
      });

    const cfg = await authService.getPublicConfig();
    expect(cfg).toEqual({ otpLength: 6, demoOtp: false, setupAvailable: false });

    const loginRes = await authService.login('faculty.bca', 'Temp@1234', false);
    expect(loginRes.status).toBe('PASSWORD_CHANGE_REQUIRED');
    if (loginRes.status === 'PASSWORD_CHANGE_REQUIRED') {
      expect(loginRes.user.email).toBe('faculty@kle.edu');
      const setPwdRes = await authService.setInitialPassword({
        userId: loginRes.user.id,
        changePasswordToken: loginRes.changePasswordToken,
        newPassword: 'NewStrong@2026',
      });
      expect(setPwdRes.user.mustChangePassword).toBe(false);
    }

    await authService.logout();

    const edgeUrls = fetchSpy.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes('/functions/v1/'));
    expect(edgeUrls).toEqual([
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/public-config',
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/auth-login',
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/auth-change-password',
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/auth-logout',
    ]);
    const loginCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).endsWith('/functions/v1/auth-login')
    );
    expect(loginCall).toBeDefined();
    expect(loginCall?.[1]?.credentials).toBeUndefined();
    expect(getHeader(loginCall?.[1], 'apikey')).toBe('sb_publishable_test_key_1234567890');
    expect(getHeader(loginCall?.[1], 'Authorization')).toBe(
      'Bearer sb_publishable_test_key_1234567890'
    );

    const changePwdCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).endsWith('/functions/v1/auth-change-password')
    );
    expect(JSON.parse(String(changePwdCall?.[1]?.body))).toEqual({
      currentPassword: 'Temp@1234',
      newPassword: 'NewStrong@2026',
    });
  });

  it('routes activation OTP flow to activate-request-otp, activate-verify-otp, and activate-complete', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/functions/v1/activate-request-otp')) {
          return makeJsonResponse({
            success: true,
            data: {
              challengeId: 42,
              maskedMobile: '+91 ******2345',
              demoCode: '654321',
            },
          });
        }
        if (url.endsWith('/functions/v1/activate-verify-otp')) {
          return makeJsonResponse({
            success: true,
            data: {
              activationToken: 'act-tok-99',
              maskedEmail: 'f***@kle.edu',
              expiresInSec: 900,
            },
          });
        }
        if (url.endsWith('/functions/v1/activate-complete')) {
          return makeJsonResponse({
            success: true,
            data: {
              access_token: 'act-jwt-1',
              refresh_token: 'act-ref-1',
              expires_in: 3600,
              user: {
                user_id: TEST_USER_UUID,
                username: 'faculty.bca',
                email: 'faculty@kle.edu',
                full_name: 'Prof. Asha Nair',
                roles: ['FACULTY'],
                account_status: 'active',
                must_change_password: false,
                course_ids: [1],
              },
            },
          });
        }
        return makeJsonResponse({ success: false }, 404);
      });

    const reqRes = await authService.activateRequestOtp('9845012345');
    expect(reqRes.challengeId).toBe(42);
    expect(reqRes.maskedDestination).toBe('+91 ******2345');
    expect(reqRes.demoCode).toBe('654321');

    const verifyRes = await authService.activateVerifyOtp(42, '654321');
    expect(verifyRes.verificationToken).toBe('act-tok-99');
    expect(verifyRes.maskedEmail).toBe('f***@kle.edu');

    const completeRes = await authService.activateComplete({
      email: 'faculty@kle.edu',
      tempPassword: 'Temp@1234',
      newPassword: 'Updated@2026',
      verificationToken: verifyRes.verificationToken,
    });
    expect(completeRes.token).toBe('act-jwt-1');
    expect(completeRes.user.accountStatus).toBe('active');

    const verifyCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).endsWith('/functions/v1/activate-verify-otp')
    );
    expect(JSON.parse(String(verifyCall?.[1]?.body))).toEqual({
      challengeId: 42,
      code: '654321',
    });

    const completeCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).endsWith('/functions/v1/activate-complete')
    );
    expect(JSON.parse(String(completeCall?.[1]?.body))).toEqual({
      activationToken: 'act-tok-99',
      email: 'faculty@kle.edu',
      temporaryPassword: 'Temp@1234',
      newPassword: 'Updated@2026',
    });
  });

  it('routes forgot-password, resendOtp, verify, and resetPassword to Edge Functions', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/functions/v1/forgot-password-request')) {
          return makeJsonResponse({
            success: true,
            data: {
              challengeId: 77,
              channel: 'EMAIL',
              maskedDestination: 'f***@kle.edu',
              cooldownSec: 60,
            },
          });
        }
        if (url.endsWith('/functions/v1/forgot-password-verify')) {
          return makeJsonResponse({
            success: true,
            data: { resetToken: 'rst-tok-77', expiresInSec: 600 },
          });
        }
        if (url.endsWith('/functions/v1/forgot-password-reset')) {
          return makeJsonResponse({
            success: true,
            data: { resetCompleted: true, message: 'Password reset successful.' },
          });
        }
        return makeJsonResponse({ success: false }, 404);
      });

    const forgotRes = await authService.forgotPassword('faculty@kle.edu', 'EMAIL');
    expect(forgotRes.challengeId).toBe(77);

    const resendRes = await authService.resendOtp(77, {
      purpose: 'PASSWORD_RESET',
      identifier: 'faculty@kle.edu',
      channel: 'EMAIL',
    });
    expect(resendRes.challengeId).toBe(77);

    const verifyRes = await authService.verifyForgotPasswordOtp(77, '112233');
    expect(verifyRes.resetToken).toBe('rst-tok-77');

    const resetRes = await authService.resetPassword('rst-tok-77', 'ResetStrong@2026');
    expect(resetRes.message).toContain('Password reset successful');

    const forgotRequests = fetchSpy.mock.calls.filter(([u]) =>
      String(u).endsWith('/functions/v1/forgot-password-request')
    );
    expect(forgotRequests).toHaveLength(2);
  });

  it('routes communication status, test sends, and log retry to Edge Functions', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/functions/v1/communications-status')) {
          return makeJsonResponse({
            success: true,
            data: {
              email: { configured: true, driver: 'resend', fromMasked: 'n***@kle.edu', lastSuccessAt: null },
              sms: { configured: true, driver: 'msg91', senderIdMasked: 'KLE***', lastSuccessAt: null },
              requireLoginOtp: false,
            },
          });
        }
        if (url.endsWith('/functions/v1/send-test-message')) {
          return makeJsonResponse({
            success: true,
            data: {
              logId: 901,
              channel: 'EMAIL',
              status: 'SENT',
              destinationMasked: 'p***@kle.edu',
              attempts: 1,
            },
          });
        }
        if (url.endsWith('/functions/v1/retry-delivery')) {
          return makeJsonResponse({
            success: true,
            data: {
              logId: 901,
              status: 'SENT',
              attempts: 2,
              error: null,
            },
          });
        }
        return makeJsonResponse({ success: false }, 404);
      });

    const status = await communicationService.getStatus(SUPER_ADMIN_ACTOR);
    expect(status.email.configured).toBe(true);
    expect(status.email.provider).toBe('resend');
    expect(status.sms.provider).toBe('msg91');

    const sent = await communicationService.sendTestEmail('principal@kle.edu', SUPER_ADMIN_ACTOR);
    expect(sent.deliveryStatus).toBe('SENT');
    expect(sent.id).toBe(901);

    const retried = await communicationService.retryLog(901, SUPER_ADMIN_ACTOR);
    expect(retried.deliveryStatus).toBe('SENT');
    expect(retried.attempts).toBe(2);

    const edgeUrls = fetchSpy.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes('/functions/v1/'));
    expect(edgeUrls).toEqual([
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/communications-status',
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/send-test-message',
      'https://acttbjfshiidjowbmzvb.supabase.co/functions/v1/retry-delivery',
    ]);
  });

  it('routes admin-create-user, one-time credentials reveal, and admin-user-action to Edge Functions', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/functions/v1/admin-create-user')) {
          return makeJsonResponse({
            success: true,
            data: {
              user: {
                id: TEST_USER_UUID,
                username: 'asha.nair',
                email: 'asha@kle.edu',
                phone: '+919845012345',
                fullName: 'Prof. Asha Nair',
                designation: 'Assistant Professor',
                department: 'BCA',
                roles: ['FACULTY'],
                courseIds: [1],
                accountStatus: 'invited',
                activationExpiresAt: '2026-12-20T10:00:00.000Z',
              },
              delivery: {
                channel: 'EMAIL',
                status: 'SENT',
                attempts: 1,
                destinationMasked: 'a***@kle.edu',
                error: null,
                logId: 501,
              },
              oneTimeCredentials: {
                username: 'asha.nair',
                temporaryPassword: 'Temp#Password99',
              },
            },
          });
        }
        if (url.endsWith('/functions/v1/admin-user-action')) {
          return makeJsonResponse({
            success: true,
            data: {
              delivery: {
                channel: 'EMAIL',
                status: 'SENT',
                attempts: 1,
                destinationMasked: 'a***@kle.edu',
                error: null,
                logId: 502,
              },
              oneTimeCredentials: {
                username: 'asha.nair',
                temporaryPassword: 'Resent#Password88',
              },
            },
          });
        }
        return makeJsonResponse({ success: false }, 404);
      });

    const mappedCourseId = registerUuidMapping('11111111-1111-4111-8111-111111111111');
    const createRes = await api.saveUser({
      fullName: 'Prof. Asha Nair',
      username: 'asha.nair',
      email: 'asha@kle.edu',
      phone: '+919845012345',
      employeeCode: 'KLE-FAC-099',
      designation: 'Assistant Professor',
      department: 'BCA',
      roles: ['FACULTY'],
      scopes: [
        {
          scopeType: 'course',
          scopeRecordId: mappedCourseId,
          scopeLabel: 'BCA',
          accessLevel: 'WRITE',
          validFrom: '2026-06-01',
          validTo: null,
          isActive: true,
        },
      ],
      sendEmail: true,
      actor: SUPER_ADMIN_ACTOR,
    });

    expect(createRes.user.authId).toBe(TEST_USER_UUID);
    expect(createRes.canRevealOnce).toBe(true);
    expect(createRes.deliveries).toHaveLength(1);

    const revealed = await api.revealUserCredentials(createRes.user.id, SUPER_ADMIN_ACTOR);
    expect(revealed).toEqual({
      username: 'asha.nair',
      temporaryPassword: 'Temp#Password99',
    });

    await expect(
      api.revealUserCredentials(createRes.user.id, SUPER_ADMIN_ACTOR)
    ).rejects.toThrow(/already been viewed/i);

    const mappedNum = registerUuidMapping(TEST_USER_UUID);
    const resendRes = await api.resendCredentials(
      mappedNum,
      { sendEmail: true },
      SUPER_ADMIN_ACTOR
    );
    expect(resendRes.canRevealOnce).toBe(true);
    expect(resendRes.deliveries[0].status).toBe('SENT');

    const actionCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).endsWith('/functions/v1/admin-user-action')
    );
    expect(JSON.parse(String(actionCall?.[1]?.body))).toEqual({
      userId: TEST_USER_UUID,
      action: 'resend_credentials',
    });
  });
});
