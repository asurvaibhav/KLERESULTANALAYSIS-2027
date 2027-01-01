// @vitest-environment jsdom
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Header } from '@/src/components/layout/Header';
import { NavPanel } from '@/src/components/layout/NavPanel';
import { api } from '@/src/services';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import type { AuthUser } from '@/src/types';

function makeUser(overrides: Partial<AuthUser>): AuthUser {
  return {
    id: 1,
    authId: '00000000-0000-4000-8000-000000000001',
    collegeId: 1,
    username: 'user',
    email: 'user@example.edu',
    fullName: 'Test User',
    designation: 'Administrator',
    department: 'Academics',
    employeeCode: 'ADM-001',
    accountStatus: 'active',
    mustChangePassword: false,
    roles: ['SUPER_ADMIN'],
    effectiveRoles: ['SUPER_ADMIN'],
    permissions: ['COLLEGE_VIEW', 'USERS_VIEW', 'AUDIT_VIEW'],
    scopes: [],
    lastLoginAt: null,
    ...overrides,
  };
}

function renderLayout() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <NavPanel />
                <Header />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Single-Course Portal Isolation UI', () => {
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

  beforeEach(() => {
    useFilterStore.getState().setAcademicYear(1);
    useFilterStore.getState().resetAcademicFilters(null);
  });

  afterEach(() => {
    cleanup();
    useAuthStore.getState().clearSession();
  });

  it('SUPER_ADMIN shows All courses without a course badge', () => {
    const superAdmin = makeUser({ roles: ['SUPER_ADMIN'], effectiveRoles: ['SUPER_ADMIN'], scopes: [] });
    useAuthStore.getState().setSessionUser(superAdmin, 'tok-sa');
    renderLayout();

    expect(screen.queryByTestId('header-course-badge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-course-badge')).not.toBeInTheDocument();
    expect(screen.getByTestId('header-scope-label')).toHaveTextContent('All courses');
  });

  it('Single-course COLLEGE_ADMIN shows course scope badge', async () => {
    vi.spyOn(api, 'getMasters').mockResolvedValue({
      colleges: [],
      programmeLevels: [],
      courses: [
        {
          id: 1,
          collegeId: 1,
          programmeLevelId: 1,
          courseCode: 'BCA',
          courseName: 'Bachelor of Computer Applications',
          durationSemesters: 6,
          isActive: true,
        },
      ],
      semesters: [],
      divisions: [],
      subjects: [],
      examTypes: [],
    });
    const bcaAdmin = makeUser({
      id: 2,
      roles: ['COLLEGE_ADMIN'],
      effectiveRoles: ['COLLEGE_ADMIN'],
      scopes: [
        {
          id: 1,
          userId: 2,
          scopeType: 'course',
          scopeRecordId: 1,
          scopeLabel: 'BCA',
          accessLevel: 'WRITE',
          validFrom: '2026-01-01',
          validTo: null,
          isActive: true,
        },
      ],
    });
    useAuthStore.getState().setSessionUser(bcaAdmin, 'tok-bca');
    renderLayout();

    const badge = await screen.findByTestId('header-course-badge');
    expect(badge).toHaveTextContent('BCA');
  });
});
