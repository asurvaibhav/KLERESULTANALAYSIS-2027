// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from '@/src/features/auth/pages/LoginPage';
import { SetupPage } from '@/src/features/auth/pages/SetupPage';
import { authService } from '@/src/services/authService';
import { useAuthStore } from '@/src/store/authStore';

function renderRoutes(initialEntries: string[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('/setup page and LoginPage link gating', () => {
  beforeAll(() => {
    class ResizeObserverMock {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
    }
  });

  beforeEach(() => {
    useAuthStore.getState().clearSession();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('redirects /setup to /login when setupAvailable is false', async () => {
    vi.spyOn(authService, 'getPublicConfig').mockResolvedValue({
      otpLength: 6,
      demoOtp: false,
      setupAvailable: false,
    });

    renderRoutes(['/setup']);

    await screen.findByText(/Institutional Sign In/i);
    expect(screen.queryByText(/First-Time Super Admin Setup/i)).not.toBeInTheDocument();
  });

  it('hides First-time setup link on LoginPage when setupAvailable is false', async () => {
    vi.spyOn(authService, 'getPublicConfig').mockResolvedValue({
      otpLength: 6,
      demoOtp: false,
      setupAvailable: false,
    });

    renderRoutes(['/login']);

    await screen.findByText(/Institutional Sign In/i);
    expect(screen.queryByRole('link', { name: /First-time setup/i })).not.toBeInTheDocument();
  });

  it('shows First-time setup link on LoginPage when setupAvailable is true', async () => {
    vi.spyOn(authService, 'getPublicConfig').mockResolvedValue({
      otpLength: 6,
      demoOtp: false,
      setupAvailable: true,
    });

    renderRoutes(['/login']);

    const setupLink = await screen.findByRole('link', { name: /First-time setup/i });
    expect(setupLink).toHaveAttribute('href', '/setup');
  });

  it('renders /setup form, validates strength, submits without session, and shows success state', async () => {
    vi.spyOn(authService, 'getPublicConfig').mockResolvedValue({
      otpLength: 6,
      demoOtp: false,
      setupAvailable: true,
    });
    const bootstrapSpy = vi.spyOn(authService, 'bootstrapSuperAdmin').mockResolvedValue({
      created: true,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        username: 'first.admin',
        email: 'first.admin@kle.edu',
        fullName: 'Dr. First Admin',
      },
    });

    renderRoutes(['/setup']);

    await screen.findByText(/First-Time Super Admin Setup/i);
    expect(screen.getByText(/Password strength/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Setup code/i), {
      target: { value: 'server-secret-setup-code-1234' },
    });
    fireEvent.change(screen.getByLabelText(/^Full name/i), {
      target: { value: 'Dr. First Admin' },
    });
    fireEvent.change(screen.getByLabelText(/^Institutional email/i), {
      target: { value: 'first.admin@kle.edu' },
    });
    fireEvent.change(screen.getByLabelText(/^Mobile number/i), {
      target: { value: '9845012345' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: 'StrongPassword@2026' },
    });
    fireEvent.change(screen.getByLabelText(/^Confirm password/i), {
      target: { value: 'StrongPassword@2026' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Super Admin/i }));

    await screen.findByText(/Super Admin created/i);
    expect(bootstrapSpy).toHaveBeenCalledWith({
      setupCode: 'server-secret-setup-code-1234',
      fullName: 'Dr. First Admin',
      email: 'first.admin@kle.edu',
      phone: '+919845012345',
      password: 'StrongPassword@2026',
    });
    expect(useAuthStore.getState().user).toBeNull();

    const goToLogin = screen.getByRole('button', { name: /Go to sign in/i });
    fireEvent.click(goToLogin);
    await waitFor(() => {
      expect(screen.getByText(/Institutional Sign In/i)).toBeInTheDocument();
    });
  });
});
