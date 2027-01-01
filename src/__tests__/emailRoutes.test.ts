import type { AddressInfo } from 'node:net';
import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSendMail, mockCreateTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return { mockSendMail: sendMail, mockCreateTransport: createTransport };
});

vi.mock('nodemailer', () => ({
  default: {
    createTransport: mockCreateTransport,
  },
}));

import { createEmailApp } from '@/server/emailRoutes';

const APP_URL = 'https://results.kle.edu';
const SUPABASE_URL = 'https://acttbjfshiidjowbmzvb.supabase.co';
const TARGET_USER_ID = '11111111-2222-4333-8444-555555555555';
const TEMP_PASSWORD = 'Abcd1234!@#$';

async function postJson(
  baseUrl: string,
  routePath: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const url = new URL(routePath, baseUrl);
    const req = http.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          const parsed = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>;
          resolve({ status: res.statusCode ?? 0, json: parsed });
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

describe('server/emailRoutes security hardening', () => {
  let server: http.Server;
  let baseUrl: string;
  let fetchMock: ReturnType<typeof vi.fn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  let callerContext: {
    account_status: string;
    roles: string[];
    full_name: string;
    course_ids: Array<string | number>;
  };
  let targetProfile: Record<string, unknown> | null;
  let targetRoles: Array<{ role_code: string }>;
  let targetScopes: Array<{ course_id: number; scope_label: string }>;

  beforeEach(async () => {
    vi.clearAllMocks();
    process.env.VITE_SUPABASE_URL = SUPABASE_URL;
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-key-test';
    process.env.APP_PUBLIC_URL = APP_URL;
    process.env.ALLOWED_ORIGINS = 'https://admin.kle.edu';
    process.env.EMAIL_USER = 'noreply@kle.edu';
    process.env.EMAIL_PASS = 'MailSecret123456';
    process.env.EMAIL_REPLY_TO = 'support@kle.edu';

    callerContext = {
      account_status: 'active',
      roles: ['COLLEGE_ADMIN'],
      full_name: 'Dr. Kavita Rao',
      course_ids: [1],
    };
    targetProfile = {
      id: TARGET_USER_ID,
      full_name: 'Prof. Asha Nair',
      email: 'asha.nair@kle.edu',
      username: 'asha.nair',
      account_status: 'invited',
      activation_expires_at: new Date(Date.now() + 72 * 3_600_000).toISOString(),
    };
    targetRoles = [{ role_code: 'FACULTY' }];
    targetScopes = [{ course_id: 1, scope_label: 'BCA — Bachelor of Computer Applications' }];

    mockSendMail.mockResolvedValue({ messageId: '<invite-1@kle.edu>' });
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    fetchMock = vi.fn(async (input: string | URL) => {
      const urlStr = String(input);
      if (urlStr.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'caller-uuid' }), { status: 200 });
      }
      if (urlStr.endsWith('/rest/v1/rpc/get_my_context')) {
        return new Response(JSON.stringify(callerContext), { status: 200 });
      }
      if (urlStr.includes('/rest/v1/profiles?')) {
        return new Response(JSON.stringify(targetProfile ? [targetProfile] : []), { status: 200 });
      }
      if (urlStr.includes('/rest/v1/user_roles?')) {
        return new Response(JSON.stringify(targetRoles), { status: 200 });
      }
      if (urlStr.includes('/rest/v1/user_data_scopes?')) {
        return new Response(JSON.stringify(targetScopes), { status: 200 });
      }
      return new Response('[]', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const app = createEmailApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    errorSpy.mockRestore();
    logSpy.mockRestore();
    warnSpy.mockRestore();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.APP_PUBLIC_URL;
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
    delete process.env.EMAIL_REPLY_TO;
  });

  it('POST /api/email/otp fails closed without Origin or auth, and returns 410 for authorized caller', async () => {
    const noOrigin = await postJson(
      baseUrl,
      '/api/email/otp',
      { toEmail: 'x@kle.edu', code: '123456' },
      { Authorization: 'Bearer valid-jwt' }
    );
    expect(noOrigin.status).toBe(403);

    const noAuth = await postJson(
      baseUrl,
      '/api/email/otp',
      { toEmail: 'x@kle.edu', code: '123456' },
      { Origin: APP_URL }
    );
    expect(noAuth.status).toBe(403);

    const disabled = await postJson(
      baseUrl,
      '/api/email/otp',
      { toEmail: 'x@kle.edu', code: '123456' },
      { Origin: APP_URL, Authorization: 'Bearer valid-jwt' }
    );
    expect(disabled.status).toBe(410);
    expect(disabled.json.message).toBe('Use the activation flow');
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('POST /api/email/faculty-invite rejects missing or disallowed Origin', async () => {
    const missingOrigin = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      { userId: TARGET_USER_ID, temporaryPassword: TEMP_PASSWORD },
      { Authorization: 'Bearer valid-jwt' }
    );
    expect(missingOrigin.status).toBe(403);

    const badOrigin = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      { userId: TARGET_USER_ID, temporaryPassword: TEMP_PASSWORD },
      { Origin: 'https://evil.example.com', Authorization: 'Bearer valid-jwt' }
    );
    expect(badOrigin.status).toBe(403);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('POST /api/email/faculty-invite rejects client-supplied link or recipient', async () => {
    const withLink = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      {
        userId: TARGET_USER_ID,
        temporaryPassword: TEMP_PASSWORD,
        activationLink: 'https://evil.example.com/phish',
      },
      { Origin: APP_URL, Authorization: 'Bearer valid-jwt' }
    );
    expect(withLink.status).toBe(400);

    const withRecipient = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      {
        userId: TARGET_USER_ID,
        temporaryPassword: TEMP_PASSWORD,
        toEmail: 'attacker@evil.example.com',
      },
      { Origin: APP_URL, Authorization: 'Bearer valid-jwt' }
    );
    expect(withRecipient.status).toBe(400);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('POST /api/email/faculty-invite rejects a user outside the College Admin course', async () => {
    callerContext.course_ids = [1];
    targetScopes = [{ course_id: 2, scope_label: 'BBA' }];

    const res = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      { userId: TARGET_USER_ID, temporaryPassword: TEMP_PASSWORD },
      { Origin: APP_URL, Authorization: 'Bearer valid-jwt' }
    );
    expect(res.status).toBe(403);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('POST /api/email/faculty-invite rejects a non-invited user', async () => {
    targetProfile = {
      ...targetProfile,
      account_status: 'active',
    };

    const res = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      { userId: TARGET_USER_ID, temporaryPassword: TEMP_PASSWORD },
      { Origin: APP_URL, Authorization: 'Bearer valid-jwt' }
    );
    expect(res.status).toBe(409);
    expect(mockSendMail).not.toHaveBeenCalled();
  });

  it('POST /api/email/faculty-invite builds email server-side with APP_PUBLIC_URL/#/activate and leaks no secrets in logs', async () => {
    const res = await postJson(
      baseUrl,
      '/api/email/faculty-invite',
      { userId: TARGET_USER_ID, temporaryPassword: TEMP_PASSWORD },
      { Origin: APP_URL, Authorization: 'Bearer valid-jwt' }
    );
    expect(res.status).toBe(200);
    expect(res.json.sent).toBe(true);
    expect(mockSendMail).toHaveBeenCalledTimes(1);

    const mail = mockSendMail.mock.calls[0][0] as Record<string, string>;
    expect(mail.to).toBe('asha.nair@kle.edu');
    expect(mail.html).toContain('Prof. Asha Nair');
    expect(mail.html).toContain('Dr. Kavita Rao');
    expect(mail.html).toContain('Faculty — BCA');
    expect(mail.html).toContain('asha.nair');
    expect(mail.html).toContain(`${APP_URL}/#/activate`);
    expect(mail.html).not.toContain('?token=');

    const capturedLogs = [
      ...errorSpy.mock.calls,
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
    ].flat().join(' ');
    expect(capturedLogs).not.toContain(TEMP_PASSWORD);
    expect(capturedLogs).not.toContain('MailSecret123456');
  });
});
