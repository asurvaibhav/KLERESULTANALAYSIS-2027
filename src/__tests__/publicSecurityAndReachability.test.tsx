// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from '@/src/features/auth/pages/LoginPage';
import {
  EDGE_FUNCTION_NAMES,
  formatEdgeUnreachableMessage,
  invokeEdgeFunction,
} from '@/src/services/supabase/supabaseClient';
import { runDiagnostics } from '@/src/features/diagnostics/diagnosticsService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { AuthUser } from '@/src/types';

const mockFrom = vi.fn();
const mockGetSession = vi.fn();
const mockRpc = vi.fn();

vi.mock('@/src/lib/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/supabase')>();
  return {
    ...actual,
    getSingleSupabaseClient: () => ({
      from: mockFrom,
      rpc: mockRpc,
      auth: {
        getSession: mockGetSession,
      },
    }),
  };
});

describe('Public pages, Diagnostics & Edge Function reachability', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    useUiStore.setState({ toasts: [] });
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isDirectLoginFallback: false,
    });
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    vi.stubEnv('VITE_SHOW_DIAGNOSTICS', 'false');
    vi.stubEnv('VITE_ALLOW_DIRECT_LOGIN', 'false');
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'aaa.bbb.ccc');
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it('shows exact toast and throws exact message when Edge Function fetch fails', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const expected = formatEdgeUnreachableMessage('auth-login');
    expect(expected).toContain('Server function auth-login is not reachable.');
    expect(expected).toContain('An administrator must deploy the Edge Functions and allow this address:');

    await expect(
      invokeEdgeFunction('auth-login', { method: 'POST', requiresAuth: false, body: {} })
    ).rejects.toThrow(expected);

    const toasts = useUiStore.getState().toasts;
    expect(toasts.some((t) => t.description === expected && t.variant === 'error')).toBe(true);
  });

  it('hides public signup link and System Diagnostics link when signed out and flag is false', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { setupAvailable: false } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.queryByText(/Create an admin account/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /System Diagnostics/i })).not.toBeInTheDocument();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('shows System Diagnostics link when VITE_SHOW_DIAGNOSTICS is true', async () => {
    vi.stubEnv('VITE_SHOW_DIAGNOSTICS', 'true');
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { setupAvailable: false } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /System Diagnostics/i })).toBeInTheDocument();
  });

  it('shows System Diagnostics link when a Super Admin is in auth store', async () => {
    const superAdmin: AuthUser = {
      id: 1,
      collegeId: null,
      username: 'admin',
      email: 'admin@kle.edu',
      fullName: 'Super Admin',
      designation: 'Admin',
      department: 'Admin',
      employeeCode: 'SA-1',
      accountStatus: 'active',
      mustChangePassword: false,
      createdVia: 'SEED',
      roles: ['SUPER_ADMIN'],
      effectiveRoles: ['SUPER_ADMIN'],
      permissions: [],
      scopes: [],
      lastLoginAt: null,
    };

    useAuthStore.setState({ user: superAdmin, isAuthenticated: true });
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { setupAvailable: false } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /System Diagnostics/i })).toBeInTheDocument();
  });

  it('shows direct sign-in warning banner while VITE_ALLOW_DIRECT_LOGIN is true', async () => {
    vi.stubEnv('VITE_ALLOW_DIRECT_LOGIN', 'true');
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { setupAvailable: false } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(
      screen.getByText(/Direct sign-in is on\. Deploy the Edge Functions and turn this off\./i)
    ).toBeInTheDocument();
  });

  it('diagnostics never calls .from() when signed out and probes all 19 Edge Functions', async () => {
    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/v1/health')) {
        return new Response('ok', { status: 200 });
      }
      if (url.endsWith('/functions/v1/public-config')) {
        return new Response(JSON.stringify({ success: true, data: { setupAvailable: false } }), {
          status: 200,
        });
      }
      if (url.endsWith('/functions/v1/admin-create-user')) {
        return new Response('not found', { status: 404 });
      }
      throw new TypeError('Failed to fetch');
    });

    const report = await runDiagnostics();
    expect(mockFrom).not.toHaveBeenCalled();
    expect(report.edgeFunctionReachability).toHaveLength(EDGE_FUNCTION_NAMES.length);
    expect(EDGE_FUNCTION_NAMES).toHaveLength(19);

    const pub = report.edgeFunctionReachability.find((r) => r.name === 'public-config');
    const createFn = report.edgeFunctionReachability.find((r) => r.name === 'admin-create-user');
    const loginFn = report.edgeFunctionReachability.find((r) => r.name === 'auth-login');

    expect(pub?.status).toBe('deployed');
    expect(createFn?.status).toBe('not deployed (404)');
    expect(loginFn?.status).toBe('blocked by CORS');
    expect(loginFn?.details).toContain('ALLOWED_ORIGINS');
  });
});
