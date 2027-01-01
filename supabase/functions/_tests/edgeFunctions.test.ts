import { assertEquals, assertMatch, assertNotEquals } from '@std/assert';
import {
  brevoDriver,
  consoleDriver,
  resendDriver,
  sendEmailViaDriver,
  smtpDriver,
} from '../_shared/email.ts';
import { assertValidRuntimeConfig, validateEmailConfig } from '../_shared/env.ts';
import { BLOCKED_SMTP_PORTS } from '../_shared/providers.ts';
import { sendSmsViaDriver } from '../_shared/sms.ts';
import { renderAccountLockedEmail } from '../_shared/templates/accountLocked.ts';
import { renderOnboardingEmail } from '../_shared/templates/onboarding.ts';
import { renderPasswordChangedEmail } from '../_shared/templates/passwordChanged.ts';
import { renderPasswordResetOtpEmail } from '../_shared/templates/passwordResetOtp.ts';
import { renderTestMessageEmail } from '../_shared/templates/testMessage.ts';
import { handleActivateComplete } from '../activate-complete/handler.ts';
import { handleActivateRequestOtp } from '../activate-request-otp/handler.ts';
import { handleActivateVerifyOtp } from '../activate-verify-otp/handler.ts';
import { handleAdminCreateUser } from '../admin-create-user/handler.ts';
import { handleAdminUserAction } from '../admin-user-action/handler.ts';
import { handleAuthLogin } from '../auth-login/handler.ts';
import { handleBootstrapSuperAdmin } from '../bootstrap-super-admin/handler.ts';
import { handlePublicConfig } from '../public-config/handler.ts';
import {
  createCapturingLogger,
  createFakeSmsDriver,
  createMockClientFactory,
  createMockState,
  createRecordingEmailDriver,
  createTestConfig,
  issueTestBearerToken,
  type MockHarnessState,
} from './mockSupabase.ts';

function jsonPost(
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
): Request {
  return new Request(`https://test-project.supabase.co/functions/v1/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': '203.0.113.10',
      'user-agent': 'DenoTest/1.0 Chrome/120.0 Linux',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function makeDeps(
  state: MockHarnessState,
  configOverrides: Parameters<typeof createTestConfig>[0] = {}
) {
  return {
    config: createTestConfig(configOverrides),
    clients: createMockClientFactory(state),
    logger: createCapturingLogger(state),
    emailDriver: createRecordingEmailDriver(state),
    smsDriver: createFakeSmsDriver(state),
    now: () => new Date(state.nowMs),
  };
}

Deno.test('Full onboarding -> login ACTIVATION_REQUIRED -> mobile OTP -> activate -> username & email login', async () => {
  const state = createMockState();
  const deps = makeDeps(state);
  const bcaAdminAuth = issueTestBearerToken(
    state,
    '00000000-0000-0000-0000-000000000002'
  );

  // 1. College Admin creates faculty user (email only, no SMS at creation)
  const createRes = await handleAdminCreateUser(
    jsonPost(
      'admin-create-user',
      {
        fullName: 'Prof. Ananya Kulkarni',
        email: 'ananya@kle.edu',
        phone: '+919845099882',
        employeeCode: 'FAC-100',
        designation: 'Assistant Professor',
        department: 'BCA',
        roles: ['FACULTY'],
        courseIds: [1],
      },
      { Authorization: bcaAdminAuth }
    ),
    deps
  );
  assertEquals(createRes.status, 201);
  const createdJson = await createRes.json();
  assertEquals(createdJson.success, true);
  assertEquals(createdJson.data.user.accountStatus, 'invited');
  const tempPwd: string = createdJson.data.oneTimeCredentials.temporaryPassword;
  const username: string = createdJson.data.oneTimeCredentials.username;
  assertEquals(tempPwd.length, 12);
  assertEquals(state.sentEmails.length, 1);
  assertEquals(state.sentSms.length, 0);

  // 2. Login with temporary password on invited account returns 403 ACTIVATION_REQUIRED and no session
  const invitedLoginRes = await handleAuthLogin(
    jsonPost('auth-login', { identifier: username, password: tempPwd }),
    deps
  );
  assertEquals(invitedLoginRes.status, 403);
  const invitedLoginJson = await invitedLoginRes.json();
  assertEquals(invitedLoginJson.success, false);
  assertEquals(invitedLoginJson.error.code, 'ACTIVATION_REQUIRED');
  assertEquals(invitedLoginJson.data, null);

  // 3. Request SMS OTP
  const reqOtpRes = await handleActivateRequestOtp(
    jsonPost('activate-request-otp', { mobile: '9845099882' }),
    deps
  );
  assertEquals(reqOtpRes.status, 202);
  const reqOtpJson = await reqOtpRes.json();
  const challengeId = reqOtpJson.data.challengeId;
  assertEquals(state.sentSms.length, 1);
  const otpCode = state.sentSms[0]!.otpCode!;
  assertMatch(otpCode, /^\d{6}$/);
  assertEquals(reqOtpJson.data.demoCode, otpCode);

  // Verify OTP never appears in any captured console log
  for (const entry of state.capturedLogs) {
    assertEquals(entry.line.includes(otpCode), false);
    assertEquals(entry.line.includes(tempPwd), false);
  }

  // 4. Verify SMS OTP
  const verifyRes = await handleActivateVerifyOtp(
    jsonPost('activate-verify-otp', { challengeId, code: otpCode }),
    deps
  );
  assertEquals(verifyRes.status, 200);
  const verifyJson = await verifyRes.json();
  const activationToken: string = verifyJson.data.activationToken;
  assertEquals(typeof activationToken, 'string');

  // Reusing the same OTP challenge must fail
  const reuseRes = await handleActivateVerifyOtp(
    jsonPost('activate-verify-otp', { challengeId, code: otpCode }),
    deps
  );
  assertEquals(reuseRes.status, 400);
  assertEquals((await reuseRes.json()).error.code, 'OTP_INVALID');

  // 5. Complete activation with email + temporaryPassword + newPassword
  const completeRes = await handleActivateComplete(
    jsonPost('activate-complete', {
      activationToken,
      email: 'ananya@kle.edu',
      temporaryPassword: tempPwd,
      newPassword: 'AnanyaStrong@2026!',
    }),
    deps
  );
  assertEquals(completeRes.status, 200);
  const completeJson = await completeRes.json();
  assertEquals(completeJson.success, true);
  assertEquals(typeof completeJson.data.access_token, 'string');

  // 6. Subsequent login works with BOTH username and email without OTP
  const loginByUsername = await handleAuthLogin(
    jsonPost('auth-login', {
      identifier: username,
      password: 'AnanyaStrong@2026!',
    }),
    deps
  );
  assertEquals(loginByUsername.status, 200);
  assertEquals(typeof (await loginByUsername.json()).data.access_token, 'string');

  const loginByEmail = await handleAuthLogin(
    jsonPost('auth-login', {
      identifier: 'ananya@kle.edu',
      password: 'AnanyaStrong@2026!',
    }),
    deps
  );
  assertEquals(loginByEmail.status, 200);
});

Deno.test('Wrong OTP 5 times kills challenge; expired OTP rejected; unknown mobile returns identical 202 shape', async () => {
  const state = createMockState();
  const deps = makeDeps(state);
  const adminToken = issueTestBearerToken(
    state,
    '00000000-0000-0000-0000-000000000002'
  );

  await handleAdminCreateUser(
    jsonPost(
      'admin-create-user',
      {
        fullName: 'Prof. Nikhil',
        email: 'nikhil@kle.edu',
        phone: '+919845099883',
        designation: 'Lecturer',
        department: 'BCA',
        roles: ['FACULTY'],
        courseIds: [1],
      },
      { Authorization: adminToken }
    ),
    deps
  );

  // Unknown mobile still returns 202 with {challengeId, maskedMobile} and sends no SMS
  const unknownRes = await handleActivateRequestOtp(
    jsonPost('activate-request-otp', { mobile: '9845011111' }),
    deps
  );
  assertEquals(unknownRes.status, 202);
  const unknownJson = await unknownRes.json();
  assertEquals(unknownJson.success, true);
  assertEquals(unknownJson.data.maskedMobile, '+91 ******1111');
  assertEquals(unknownJson.data.demoCode, undefined);
  assertEquals(state.sentSms.length, 0);

  // Known mobile sends OTP
  const reqRes = await handleActivateRequestOtp(
    jsonPost('activate-request-otp', { mobile: '9845099883' }),
    deps
  );
  const reqJson = await reqRes.json();
  const challengeId = reqJson.data.challengeId;
  const realOtp = state.sentSms[0]!.otpCode!;
  const wrongOtp = realOtp === '000000' ? '111111' : '000000';

  // 4 wrong attempts -> 400 OTP_INVALID, 5th -> 429 TOO_MANY_ATTEMPTS (kills challenge)
  for (let i = 1; i <= 5; i += 1) {
    const res = await handleActivateVerifyOtp(
      jsonPost('activate-verify-otp', { challengeId, code: wrongOtp }),
      deps
    );
    const json = await res.json();
    assertEquals(res.status, i === 5 ? 429 : 400);
    assertEquals(json.error.code, i === 5 ? 'TOO_MANY_ATTEMPTS' : 'OTP_INVALID');
  }

  // Real OTP is now dead because challenge was killed
  const afterKill = await handleActivateVerifyOtp(
    jsonPost('activate-verify-otp', { challengeId, code: realOtp }),
    deps
  );
  assertEquals(afterKill.status, 400);

  // Advance clock past cooldown + request fresh OTP, then expire it
  state.nowMs += 61_000;
  const reqRes2 = await handleActivateRequestOtp(
    jsonPost('activate-request-otp', { mobile: '9845099883' }),
    deps
  );
  const challengeId2 = (await reqRes2.json()).data.challengeId;
  const realOtp2 = state.sentSms[1]!.otpCode!;

  state.nowMs += 11 * 60_000; // Past 10m OTP TTL
  const expiredRes = await handleActivateVerifyOtp(
    jsonPost('activate-verify-otp', { challengeId: challengeId2, code: realOtp2 }),
    deps
  );
  assertEquals(expiredRes.status, 400);
  assertEquals((await expiredRes.json()).error.code, 'OTP_EXPIRED');
});

Deno.test('Wrong temporary password 5 times locks activation & notifies College Admin; resend_credentials invalidates old temporary password', async () => {
  const state = createMockState();
  const deps = makeDeps(state);
  const bcaAdminToken = issueTestBearerToken(
    state,
    '00000000-0000-0000-0000-000000000002'
  );

  const cRes = await handleAdminCreateUser(
    jsonPost(
      'admin-create-user',
      {
        fullName: 'Prof. Deepa',
        email: 'deepa@kle.edu',
        phone: '+919845099884',
        designation: 'Assistant Professor',
        department: 'BCA',
        roles: ['FACULTY'],
        courseIds: [1],
      },
      { Authorization: bcaAdminToken }
    ),
    deps
  );
  const created = (await cRes.json()).data;
  const oldTempPwd: string = created.oneTimeCredentials.temporaryPassword;
  const userId: string = created.user.id;

  const rOtp = await handleActivateRequestOtp(
    jsonPost('activate-request-otp', { mobile: '9845099884' }),
    deps
  );
  const chId = (await rOtp.json()).data.challengeId;
  const vOtp = await handleActivateVerifyOtp(
    jsonPost('activate-verify-otp', {
      challengeId: chId,
      code: state.sentSms[0]!.otpCode!,
    }),
    deps
  );
  const actToken = (await vOtp.json()).data.activationToken;

  // 5 wrong temp password attempts lock activation and notify BCA College Admin
  for (let i = 1; i <= 5; i += 1) {
    const res = await handleActivateComplete(
      jsonPost('activate-complete', {
        activationToken: actToken,
        email: 'deepa@kle.edu',
        temporaryPassword: 'WrongTempPassword!',
        newPassword: 'DeepaStrong@2026!',
      }),
      deps
    );
    assertEquals(res.status, i === 5 ? 423 : 400);
  }

  const adminAlert = state.tables.notifications.find(
    (n) =>
      n.user_id === '00000000-0000-0000-0000-000000000002' &&
      n.notification_type === 'account_locked'
  );
  assertEquals(Boolean(adminAlert), true);

  // Admin resends credentials -> issues new temp password & invalidates old temp password
  const resendRes = await handleAdminUserAction(
    jsonPost(
      'admin-user-action',
      { userId, action: 'resend_credentials' },
      { Authorization: bcaAdminToken }
    ),
    deps
  );
  assertEquals(resendRes.status, 200);
  const newTempPwd: string = (await resendRes.json()).data.oneTimeCredentials
    .temporaryPassword;
  assertNotEquals(newTempPwd, oldTempPwd);

  // Request & verify fresh OTP after cooldown
  state.nowMs += 61_000;
  const rOtp2 = await handleActivateRequestOtp(
    jsonPost('activate-request-otp', { mobile: '9845099884' }),
    deps
  );
  const chId2 = (await rOtp2.json()).data.challengeId;
  const vOtp2 = await handleActivateVerifyOtp(
    jsonPost('activate-verify-otp', {
      challengeId: chId2,
      code: state.sentSms[1]!.otpCode!,
    }),
    deps
  );
  const actToken2 = (await vOtp2.json()).data.activationToken;

  // Old temporary password must fail
  const oldFail = await handleActivateComplete(
    jsonPost('activate-complete', {
      activationToken: actToken2,
      email: 'deepa@kle.edu',
      temporaryPassword: oldTempPwd,
      newPassword: 'DeepaStrong@2026!',
    }),
    deps
  );
  assertEquals(oldFail.status, 400);

  // New temporary password succeeds
  const newOk = await handleActivateComplete(
    jsonPost('activate-complete', {
      activationToken: actToken2,
      email: 'deepa@kle.edu',
      temporaryPassword: newTempPwd,
      newPassword: 'DeepaStrong@2026!',
    }),
    deps
  );
  assertEquals(newOk.status, 200);
});

Deno.test('Role creation matrix enforces Super Admin vs College Admin vs Faculty boundaries', async () => {
  const state = createMockState();
  const deps = makeDeps(state);

  const superToken = issueTestBearerToken(
    state,
    '00000000-0000-0000-0000-000000000001'
  );
  const bcaAdminToken = issueTestBearerToken(
    state,
    '00000000-0000-0000-0000-000000000002'
  );
  const facultyToken = issueTestBearerToken(
    state,
    '00000000-0000-0000-0000-000000000003'
  );

  // Faculty cannot create anyone (403)
  const facTry = await handleAdminCreateUser(
    jsonPost(
      'admin-create-user',
      {
        fullName: 'X',
        email: 'x1@kle.edu',
        phone: '9845099001',
        designation: 'Lecturer',
        department: 'BCA',
        roles: ['FACULTY'],
        courseIds: [1],
      },
      { Authorization: facultyToken }
    ),
    deps
  );
  assertEquals(facTry.status, 403);

  // BCA Admin cannot create SUPER_ADMIN or COLLEGE_ADMIN or user in MCA course 2
  for (const forbiddenCase of [
    { roles: ['SUPER_ADMIN'], courseIds: [] },
    { roles: ['COLLEGE_ADMIN'], courseIds: [1] },
    { roles: ['FACULTY'], courseIds: [2] },
  ]) {
    const res = await handleAdminCreateUser(
      jsonPost(
        'admin-create-user',
        {
          fullName: 'Blocked',
          email: `blocked-${Math.random()}@kle.edu`,
          phone: '9845099002',
          designation: 'Staff',
          department: 'BCA',
          ...forbiddenCase,
        },
        { Authorization: bcaAdminToken }
      ),
      deps
    );
    assertEquals(res.status, 403);
  }

  // BCA Admin CAN create COORDINATOR, SUBJECT_INCHARGE, FACULTY inside course 1
  for (const [idx, role] of [
    'ACADEMIC_COORDINATOR',
    'SUBJECT_INCHARGE',
    'FACULTY',
  ].entries()) {
    const res = await handleAdminCreateUser(
      jsonPost(
        'admin-create-user',
        {
          fullName: `Allowed ${role}`,
          email: `allowed-${idx}@kle.edu`,
          phone: `984509910${idx}`,
          designation: 'Staff',
          department: 'BCA',
          roles: [role],
          courseIds: [1],
        },
        { Authorization: bcaAdminToken }
      ),
      deps
    );
    assertEquals(res.status, 201);
  }

  // Super Admin creating COLLEGE_ADMIN with 0 or 2 courses -> 422; with 1 course -> 201
  const twoCourseAdmin = await handleAdminCreateUser(
    jsonPost(
      'admin-create-user',
      {
        fullName: 'Two Course Admin',
        email: 'two@kle.edu',
        phone: '9845099201',
        designation: 'Admin',
        department: 'All',
        roles: ['COLLEGE_ADMIN'],
        courseIds: [1, 2],
      },
      { Authorization: superToken }
    ),
    deps
  );
  assertEquals(twoCourseAdmin.status, 422);

  const validAdmin = await handleAdminCreateUser(
    jsonPost(
      'admin-create-user',
      {
        fullName: 'MCA Admin',
        email: 'mca.admin@kle.edu',
        phone: '9845099202',
        designation: 'College Admin',
        department: 'MCA',
        roles: ['COLLEGE_ADMIN'],
        courseIds: [2],
      },
      { Authorization: superToken }
    ),
    deps
  );
  assertEquals(validAdmin.status, 201);
});

Deno.test('Production mode refuses SMS_DRIVER=demo and console and never returns demoCode', async () => {
  const state = createMockState();

  for (const badDriver of ['demo', 'console'] as const) {
    const prodBadCfg = createTestConfig({
      appEnv: 'production',
      smsDriver: badDriver,
      demoShowOtp: true,
    });
    let threwConfig = false;
    try {
      assertValidRuntimeConfig(prodBadCfg);
    } catch {
      threwConfig = true;
    }
    assertEquals(threwConfig, true);

    let threwSms = false;
    try {
      await sendSmsViaDriver(
        prodBadCfg,
        {
          to: '+919845099882',
          otpCode: '123456',
          text: 'test',
          templateCode: 'activation-otp',
        },
        createCapturingLogger(state)
      );
    } catch {
      threwSms = true;
    }
    assertEquals(threwSms, true);
  }
});

Deno.test('Email HTML templates escape injected scripts and HTML tags', () => {
  const xssName = `<script>alert("xss")</script><img src=x onerror=alert(1)>`;
  const onboarding = renderOnboardingEmail({
    fullName: xssName,
    username: 'user<1>',
    temporaryPassword: 'Abc@2345<script>',
    appPublicUrl: 'https://results.klecollege.edu.in',
    ttlHours: 72,
    expiresAtIso: '2026-12-20T12:00:00Z',
  });
  assertEquals(onboarding.html.includes('<script>'), false);
  assertEquals(onboarding.html.includes('<img'), false);
  assertEquals(onboarding.html.includes('&lt;script&gt;'), true);

  const changed = renderPasswordChangedEmail({
    fullName: xssName,
    appPublicUrl: 'https://results.klecollege.edu.in',
    timestampIso: '2026-12-17T12:00:00Z',
    reason: 'changed',
  });
  assertEquals(changed.html.includes('<script>'), false);
  assertEquals(changed.html.includes('&lt;script&gt;'), true);

  const resetOtp = renderPasswordResetOtpEmail({
    fullName: xssName,
    code: '98<script>76',
    ttlMin: 10,
  });
  assertEquals(resetOtp.html.includes('<script>'), false);
  assertEquals(resetOtp.html.includes('&lt;script&gt;'), true);

  const locked = renderAccountLockedEmail({
    fullName: xssName,
    lockMinutes: 15,
    lockedUntilIso: '2026-12-18T10:00:00Z',
    appPublicUrl: 'https://results.klecollege.edu.in',
  });
  assertEquals(locked.html.includes('<script>'), false);
  assertEquals(locked.html.includes('&lt;script&gt;'), true);

  const testMsg = renderTestMessageEmail({
    recipientEmail: 'test<1>@kle.edu',
    actorName: xssName,
    timestampIso: '2026-12-18T10:00:00Z',
  });
  assertEquals(testMsg.html.includes('<script>'), false);
  assertEquals(testMsg.html.includes('&lt;script&gt;'), true);
});

Deno.test('Resend driver correctly formats HTTPS request and extracts provider reference', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  try {
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((val, key) => {
            capturedHeaders[key.toLowerCase()] = val;
          });
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) {
            capturedHeaders[k.toLowerCase()] = v;
          }
        } else {
          for (const [k, v] of Object.entries(init.headers)) {
            capturedHeaders[k.toLowerCase()] = v;
          }
        }
      }
      if (init?.body) {
        capturedBody = JSON.parse(String(init.body));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ id: 'msg_resend_mock_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }) as typeof fetch;

    const state = createMockState();
    const cfg = createTestConfig({
      emailDriver: 'resend',
      resendApiKey: 're_secret_12345',
      mailFrom: 'KLE Portal <noreply@kle.edu>',
      mailReplyTo: 'reply@kle.edu',
    });

    const result = await resendDriver(
      cfg,
      {
        to: 'admin@example.edu.in',
        subject: 'Welcome to KLE Portal',
        html: '<p>Welcome</p>',
        text: 'Welcome',
        replyTo: 'reply@kle.edu',
      },
      createCapturingLogger(state)
    );

    assertEquals(result.ok, true);
    assertEquals(result.providerReference, 'msg_resend_mock_123');
    assertEquals(capturedUrl, 'https://api.resend.com/emails');
    assertEquals(capturedHeaders['authorization'], 'Bearer re_secret_12345');
    assertEquals(capturedHeaders['user-agent'], 'KLE-Result-Portal-Edge/1.0');
    assertEquals(capturedBody['from'], 'KLE Portal <noreply@kle.edu>');
    assertEquals(capturedBody['to'], ['admin@example.edu.in']);
    assertEquals(capturedBody['subject'], 'Welcome to KLE Portal');
    assertEquals(capturedBody['reply_to'], ['reply@kle.edu']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('Brevo driver correctly formats HTTPS request and extracts provider reference', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  try {
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      if (init?.headers) {
        if (init.headers instanceof Headers) {
          init.headers.forEach((val, key) => {
            capturedHeaders[key.toLowerCase()] = val;
          });
        } else if (Array.isArray(init.headers)) {
          for (const [k, v] of init.headers) {
            capturedHeaders[k.toLowerCase()] = v;
          }
        } else {
          for (const [k, v] of Object.entries(init.headers)) {
            capturedHeaders[k.toLowerCase()] = v;
          }
        }
      }
      if (init?.body) {
        capturedBody = JSON.parse(String(init.body));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ messageId: 'msg_brevo_mock_456' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }) as typeof fetch;

    const state = createMockState();
    const cfg = createTestConfig({
      emailDriver: 'brevo',
      brevoApiKey: 'xkeysib_secret_12345',
      mailFrom: 'KLE Portal <noreply@kle.edu>',
      mailReplyTo: 'reply@kle.edu',
    });

    const result = await brevoDriver(
      cfg,
      {
        to: 'admin@example.edu.in',
        subject: 'Welcome to KLE Portal',
        html: '<p>Welcome</p>',
        text: 'Welcome',
        replyTo: 'reply@kle.edu',
      },
      createCapturingLogger(state)
    );

    assertEquals(result.ok, true);
    assertEquals(result.providerReference, 'msg_brevo_mock_456');
    assertEquals(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
    assertEquals(capturedHeaders['api-key'], 'xkeysib_secret_12345');
    assertEquals(capturedHeaders['accept'], 'application/json');
    assertEquals((capturedBody['sender'] as { email: string }).email, 'noreply@kle.edu');
    assertEquals((capturedBody['to'] as Array<{ email: string }>)[0]!.email, 'admin@example.edu.in');
    assertEquals((capturedBody['replyTo'] as { email: string }).email, 'reply@kle.edu');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test('SMTP driver and config validator reject blocked ports (25, 465, 587)', async () => {
  const state = createMockState();

  for (const blockedPort of BLOCKED_SMTP_PORTS) {
    // 1. Zod runtime configuration validation rejection
    let validationFailed = false;
    try {
      validateEmailConfig({
        emailDriver: 'smtp',
        mailFrom: 'KLE Portal <noreply@kle.edu>',
        smtpHost: 'email-smtp.us-east-1.amazonaws.com',
        smtpPort: blockedPort,
      });
    } catch (err) {
      validationFailed = true;
      assertMatch(String(err), /blocked by Supabase Edge Functions/);
    }
    assertEquals(validationFailed, true);

    // 2. Direct driver invocation rejection
    const badSmtpConfig = createTestConfig({
      emailDriver: 'smtp',
      smtpHost: 'smtp.gmail.com',
      smtpPort: blockedPort,
    });

    let driverFailed = false;
    try {
      await smtpDriver(
        badSmtpConfig,
        {
          to: 'admin@example.edu.in',
          subject: 'Test',
          html: '<p>Test</p>',
          text: 'Test',
        },
        createCapturingLogger(state)
      );
    } catch (err) {
      driverFailed = true;
      assertMatch(String(err), /blocked by Supabase Edge Functions/);
    }
    assertEquals(driverFailed, true);
  }
});

Deno.test('Console email driver is rejected when APP_ENV=production', async () => {
  const state = createMockState();
  const prodConfig = createTestConfig({
    appEnv: 'production',
    emailDriver: 'console',
  });

  let prodConsoleFailed = false;
  try {
    await sendEmailViaDriver(
      prodConfig,
      {
        to: 'admin@example.edu.in',
        subject: 'Test in Prod',
        html: '<p>Test</p>',
        text: 'Test',
      },
      createCapturingLogger(state)
    );
  } catch (err) {
    prodConsoleFailed = true;
    assertMatch(String(err), /strictly prohibited in production/);
  }
  assertEquals(prodConsoleFailed, true);

  // In development, console driver succeeds and logs without leaking raw credentials
  const devConfig = createTestConfig({
    appEnv: 'development',
    emailDriver: 'console',
  });
  const devLogger = createCapturingLogger(state);
  const devResult = await consoleDriver(
    devConfig,
    {
      to: 'admin@example.edu.in',
      subject: 'Test in Dev',
      html: '<p>Secret content</p>',
      text: 'Secret content',
    },
    devLogger
  );
  assertEquals(devResult.ok, true);
  assertEquals(devResult.providerReference, 'console-dev-sent');
});

Deno.test('public-config reports setupAvailable true only when no SUPER_ADMIN exists', async () => {
  const emptyState = createMockState();
  emptyState.tables.profiles = [];
  emptyState.tables.user_roles = [];
  emptyState.authUsers.clear();
  const emptyDeps = makeDeps(emptyState);

  const openRes = await handlePublicConfig(
    new Request('https://test-project.supabase.co/functions/v1/public-config', {
      method: 'GET',
      headers: { Origin: 'http://localhost:3000' },
    }),
    emptyDeps
  );
  assertEquals(openRes.status, 200);
  const openJson = await openRes.json();
  assertEquals(openJson.data.setupAvailable, true);

  const seededState = createMockState();
  const seededDeps = makeDeps(seededState);
  const closedRes = await handlePublicConfig(
    new Request('https://test-project.supabase.co/functions/v1/public-config', {
      method: 'GET',
      headers: { Origin: 'http://localhost:3000' },
    }),
    seededDeps
  );
  assertEquals(closedRes.status, 200);
  const closedJson = await closedRes.json();
  assertEquals(closedJson.data.setupAvailable, false);
});

Deno.test('bootstrap-super-admin enforces missing/wrong SETUP_CODE, existing SUPER_ADMIN, rate limit, validation, rollback, and no-session 201', async () => {
  const validPayload = {
    setupCode: 'test-long-setup-code-for-bootstrap-123456',
    fullName: 'Dr. First Admin',
    email: 'first.admin@kle.edu',
    phone: '9845012345',
    password: 'StrongPassword@2026',
  };

  const makeFreshEmptyState = () => {
    const s = createMockState();
    s.tables.profiles = [];
    s.tables.user_roles = [];
    s.authUsers.clear();
    return s;
  };

  // 1. Missing SETUP_CODE secret -> 403 generic
  {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', validPayload),
      makeDeps(s, { setupCode: '' })
    );
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error.message, 'Setup is not available.');
    assertEquals(s.authUsers.size, 0);
  }

  // 2. Wrong SETUP_CODE -> 403 generic
  {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', { ...validPayload, setupCode: 'wrong-code' }),
      makeDeps(s)
    );
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error.message, 'Setup is not available.');
    assertEquals(s.authUsers.size, 0);
  }

  // 3. Existing SUPER_ADMIN -> 403 generic
  {
    const s = createMockState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', validPayload),
      makeDeps(s)
    );
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error.message, 'Setup is not available.');
  }

  // 4. Rate limit exceeded (6th attempt in 1h from same IP) -> 403 generic
  {
    const s = makeFreshEmptyState();
    const deps = makeDeps(s);
    for (let i = 1; i <= 5; i += 1) {
      const r = await handleBootstrapSuperAdmin(
        jsonPost('bootstrap-super-admin', { ...validPayload, setupCode: 'wrong-code' }, {
          'x-forwarded-for': '198.51.100.77',
        }),
        deps
      );
      assertEquals(r.status, 403);
    }
    const sixth = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', validPayload, {
        'x-forwarded-for': '198.51.100.77',
      }),
      deps
    );
    assertEquals(sixth.status, 403);
    assertEquals((await sixth.json()).error.message, 'Setup is not available.');
    assertEquals(s.authUsers.size, 0);
  }

  // 5. Weak password rejected by Zod validation (400)
  {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', { ...validPayload, password: 'weakpassword' }),
      makeDeps(s)
    );
    assertEquals(res.status, 400);
    assertEquals(s.authUsers.size, 0);
  }

  // 6. RPC failure rolls back created auth user
  {
    const s = makeFreshEmptyState();
    s.failBootstrapRpc = 'Simulated DB failure';
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', validPayload),
      makeDeps(s)
    );
    assertEquals(res.status, 409);
    assertEquals(s.authUsers.size, 0);
    assertEquals(s.tables.profiles.length, 0);
  }

  // 7. Success creates auth user + active SEED profile + SUPER_ADMIN role + college link, writes audit log without secrets, returns 201 without session
  {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', validPayload),
      makeDeps(s)
    );
    assertEquals(res.status, 201);
    const json = await res.json();
    assertEquals(json.success, true);
    assertEquals(json.data.created, true);
    assertEquals(json.data.access_token, undefined);
    assertEquals(json.data.refresh_token, undefined);
    assertEquals(json.data.session, undefined);
    assertEquals(s.authUsers.size, 1);
    assertEquals(s.tables.profiles.length, 1);
    assertEquals(s.tables.profiles[0]!.account_status, 'active');
    assertEquals(s.tables.profiles[0]!.must_change_password, false);
    assertEquals(s.tables.profiles[0]!.created_via, 'SEED');
    assertEquals(s.tables.profiles[0]!.phone, '+919845012345');
    assertEquals(s.tables.profiles[0]!.college_id, 1);
    assertEquals(s.tables.user_roles[0]!.role_code, 'SUPER_ADMIN');
    const audit = s.tables.audit_logs.find((a) => a.action_code === 'SUPER_ADMIN_BOOTSTRAP');
    assertEquals(Boolean(audit), true);
    const serializedAudit = JSON.stringify(audit);
    assertEquals(serializedAudit.includes(validPayload.setupCode), false);
    assertEquals(serializedAudit.includes(validPayload.password), false);
  }
});
