// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UserAvatar } from '@/src/components/ui/UserAvatar';
import { ProfilePage } from '@/src/features/profile/pages/ProfilePage';
import { profileMediaService } from '@/src/services/profileMediaService';
import { useAuthStore } from '@/src/store/authStore';
import type { AuthUser } from '@/src/types';

const TEST_ADMIN: AuthUser = {
  id: 1,
  authId: '11111111-1111-4111-8111-111111111111',
  collegeId: 1,
  username: 'admin.kle',
  email: 'admin@example.edu',
  fullName: 'Dr. Kulkarni',
  designation: 'Principal',
  department: 'Administration',
  employeeCode: 'KLE-001',
  accountStatus: 'active',
  mustChangePassword: false,
  roles: ['SUPER_ADMIN'],
  effectiveRoles: ['SUPER_ADMIN'],
  permissions: ['COLLEGE_VIEW'],
  scopes: [],
  lastLoginAt: null,
};

describe('ProfilePage & UserAvatar', () => {
  beforeAll(() => {
    class ResizeObserverMock {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = ResizeObserverMock;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
    profileMediaService.clearMemoryCache();
  });

  it('renders initials when no photo is stored', () => {
    render(<UserAvatar userId={TEST_ADMIN.id} name={TEST_ADMIN.fullName} size="md" />);
    expect(screen.getByText('DK')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('renders ProfilePage with authenticated user details', () => {
    useAuthStore.getState().setSessionUser(TEST_ADMIN, 'tok-test');
    vi.spyOn(profileMediaService, 'getUrl').mockReturnValue(null);
    vi.spyOn(profileMediaService, 'load').mockResolvedValue(null);

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/profile']}>
          <Routes>
            <Route path="*" element={<ProfilePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getAllByText(/Dr\. Kulkarni/i).length).toBeGreaterThan(0);
    expect(screen.getByDisplayValue('admin@example.edu')).toBeInTheDocument();
  });
});
