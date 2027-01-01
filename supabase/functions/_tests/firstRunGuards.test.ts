import { describe, expect, it } from 'vitest';
import { handleBootstrapSuperAdmin } from '../bootstrap-super-admin/handler.ts';
import { handlePublicConfig } from '../public-config/handler.ts';
import {
  createCapturingLogger,
  createFakeSmsDriver,
  createMockClientFactory,
  createMockState,
  createRecordingEmailDriver,
  createTestConfig,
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
      'user-agent': 'Vitest/1.0',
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

function makeFreshEmptyState(): MockHarnessState {
  const s = createMockState();
  s.tables.profiles = [];
  s.tables.user_roles = [];
  s.authUsers.clear();
  return s;
}

const VALID_PAYLOAD = {
  setupCode: 'test-long-setup-code-for-bootstrap-123456',
  fullName: 'Dr. First Admin',
  email: 'first.admin@kle.edu',
  phone: '9845012345',
  password: 'StrongPassword@2026',
};

describe('Edge Function guards: public-config & bootstrap-super-admin', () => {
  it('public-config returns setupAvailable=true only when no SUPER_ADMIN exists', async () => {
    const emptyState = makeFreshEmptyState();
    const openRes = await handlePublicConfig(
      new Request('https://test-project.supabase.co/functions/v1/public-config', {
        method: 'GET',
        headers: { Origin: 'http://localhost:3000' },
      }),
      makeDeps(emptyState)
    );
    expect(openRes.status).toBe(200);
    expect((await openRes.json()).data.setupAvailable).toBe(true);

    const seededState = createMockState();
    const closedRes = await handlePublicConfig(
      new Request('https://test-project.supabase.co/functions/v1/public-config', {
        method: 'GET',
        headers: { Origin: 'http://localhost:3000' },
      }),
      makeDeps(seededState)
    );
    expect(closedRes.status).toBe(200);
    expect((await closedRes.json()).data.setupAvailable).toBe(false);
  });

  it('refuses with generic 403 when SETUP_CODE secret is missing', async () => {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', VALID_PAYLOAD),
      makeDeps(s, { setupCode: '' })
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toBe('Setup is not available.');
    expect(s.authUsers.size).toBe(0);
  });

  it('refuses with generic 403 when SETUP_CODE does not match', async () => {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', { ...VALID_PAYLOAD, setupCode: 'wrong-code' }),
      makeDeps(s)
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toBe('Setup is not available.');
    expect(s.authUsers.size).toBe(0);
  });

  it('refuses with generic 403 when any SUPER_ADMIN already exists', async () => {
    const s = createMockState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', VALID_PAYLOAD),
      makeDeps(s)
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toBe('Setup is not available.');
  });

  it('refuses with generic 403 after 5 attempts per hour from the same IP', async () => {
    const s = makeFreshEmptyState();
    const deps = makeDeps(s);
    for (let i = 1; i <= 5; i += 1) {
      const r = await handleBootstrapSuperAdmin(
        jsonPost(
          'bootstrap-super-admin',
          { ...VALID_PAYLOAD, setupCode: 'wrong-code' },
          { 'x-forwarded-for': '198.51.100.77' }
        ),
        deps
      );
      expect(r.status).toBe(403);
    }

    const sixth = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', VALID_PAYLOAD, {
        'x-forwarded-for': '198.51.100.77',
      }),
      deps
    );
    expect(sixth.status).toBe(403);
    expect((await sixth.json()).error.message).toBe('Setup is not available.');
    expect(s.authUsers.size).toBe(0);
  });

  it('rejects weak password and invalid mobile with 400 validation error', async () => {
    const s = makeFreshEmptyState();
    const weakRes = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', { ...VALID_PAYLOAD, password: 'weakpassword' }),
      makeDeps(s)
    );
    expect(weakRes.status).toBe(400);
    expect(s.authUsers.size).toBe(0);

    const badPhoneRes = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', { ...VALID_PAYLOAD, phone: '1234567890' }),
      makeDeps(s)
    );
    expect(badPhoneRes.status).toBe(400);
    expect(s.authUsers.size).toBe(0);
  });

  it('rolls back auth user if atomic DB RPC fails', async () => {
    const s = makeFreshEmptyState();
    s.failBootstrapRpc = 'Simulated DB failure';
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', VALID_PAYLOAD),
      makeDeps(s)
    );
    expect(res.status).toBe(409);
    expect(s.authUsers.size).toBe(0);
    expect(s.tables.profiles).toHaveLength(0);
  });

  it('creates active SEED Super Admin with college link, logs audit without secrets, and returns 201 without session', async () => {
    const s = makeFreshEmptyState();
    const res = await handleBootstrapSuperAdmin(
      jsonPost('bootstrap-super-admin', VALID_PAYLOAD),
      makeDeps(s)
    );
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.created).toBe(true);
    expect(json.data.access_token).toBeUndefined();
    expect(json.data.refresh_token).toBeUndefined();
    expect(json.data.session).toBeUndefined();

    expect(s.authUsers.size).toBe(1);
    expect(s.tables.profiles).toHaveLength(1);
    expect(s.tables.profiles[0]).toMatchObject({
      email: 'first.admin@kle.edu',
      phone: '+919845012345',
      college_id: 1,
      account_status: 'active',
      must_change_password: false,
      created_via: 'SEED',
    });
    expect(s.tables.user_roles[0]).toMatchObject({ role_code: 'SUPER_ADMIN' });

    const audit = s.tables.audit_logs.find(
      (a) => a.action_code === 'SUPER_ADMIN_BOOTSTRAP'
    );
    expect(audit).toBeDefined();
    const serializedAudit = JSON.stringify(audit);
    expect(serializedAudit).not.toContain(VALID_PAYLOAD.setupCode);
    expect(serializedAudit).not.toContain(VALID_PAYLOAD.password);
  });
});
