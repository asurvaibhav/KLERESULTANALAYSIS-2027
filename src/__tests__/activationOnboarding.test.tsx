// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivateAccountPage } from '@/src/features/auth/pages/ActivateAccountPage';
import { LoginPage } from '@/src/features/auth/pages/LoginPage';
import { AuthServiceError, authService } from '@/src/services/authService';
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
          <Route path="/activate" element={<ActivateAccountPage />} />
          <Route path="/dashboard" element={<div>Dashboard Ready</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Activation & Login Flow', () => {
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
    vi.spyOn(authService, 'getPublicConfig').mockResolvedValue({
      otpLength: 6,
      demoOtp: false,
      setupAvailable: false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('rejects invited account login with ACTIVATION_REQUIRED and links to /activate', async () => {
    vi.spyOn(authService, 'login').mockRejectedValue(
      new AuthServiceError(
        'ACTIVATION_REQUIRED',
        'This account requires activation before signing in.'
      )
    );

    renderRoutes(['/login']);

    fireEvent.change(screen.getByLabelText(/Institutional ID, Email, or Username/i), {
      target: { value: 'invited@example.edu' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: 'Temp@123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

    const alert = await screen.findByRole('alert', undefined, { timeout: 3000 });
    expect(alert).toHaveTextContent(/requires activation/i);
    const activateLink = within(alert).getByRole('link', {
      name: /Activate your account/i,
    });
    expect(activateLink).toHaveAttribute('href', '/activate');
  });

  it('renders activation email and mobile step and calls activateRequestOtp with chosen channel', async () => {
    const reqSpy = vi.spyOn(authService, 'activateRequestOtp').mockResolvedValue({
      challengeId: 55,
      channel: 'SMS',
      maskedMobile: '+91 ******9876',
      maskedDestination: '+91 ******9876',
      expiresInSec: 600,
      resendCooldownSec: 60,
    });

    renderRoutes(['/activate']);
    const emailInput = screen.getByPlaceholderText('name@example.edu.in');
    const mobileInput = screen.getByPlaceholderText('9845000007');
    fireEvent.change(emailInput, { target: { value: 'faculty@example.edu.in' } });
    fireEvent.change(mobileInput, { target: { value: '9876549876' } });
    fireEvent.click(screen.getByRole('button', { name: /Mobile \(SMS\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Send/i }));

    await screen.findByText(/9876/);
    expect(reqSpy).toHaveBeenCalledWith('9876549876', {
      email: 'faculty@example.edu.in',
      channel: 'SMS',
    });
  });
});
