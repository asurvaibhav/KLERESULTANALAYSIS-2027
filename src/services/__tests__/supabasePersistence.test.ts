import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@/src/types';

const { mockFrom, mockRpc, mockGetSession } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockGetSession: vi.fn(),
}));

vi.mock('@/src/lib/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/supabase')>();
  const mockClient = {
    from: mockFrom,
    rpc: mockRpc,
    auth: { getSession: mockGetSession },
  };
  return {
    ...actual,
    getSingleSupabaseClient: () => mockClient,
    getSupabaseClient: () => mockClient,
  };
});

import { supabaseDataApi } from '@/src/services/supabase/supabaseDataApi';
import { notificationService } from '@/src/services/notificationService';
import { registerUuidMapping } from '@/src/services/supabase/supabaseClient';

const SUPER_ADMIN: AuthUser = {
  id: 1,
  authId: '00000000-0000-4000-8000-000000000001',
  collegeId: 1,
  username: 'admin.test',
  email: 'admin@example.edu',
  fullName: 'Test Super Admin',
  designation: 'Principal',
  department: 'Administration',
  employeeCode: 'ADM-001',
  accountStatus: 'active',
  mustChangePassword: false,
  roles: ['SUPER_ADMIN'],
  effectiveRoles: ['SUPER_ADMIN'],
  permissions: ['MASTERS_CREATE', 'MASTERS_EDIT', 'USERS_VIEW', 'USERS_EDIT'],
  scopes: [],
  lastLoginAt: null,
};

function makeChain(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  const returnSelf = () => chain;
  chain.select = vi.fn(returnSelf);
  chain.insert = vi.fn(returnSelf);
  chain.update = vi.fn(returnSelf);
  chain.upsert = vi.fn(returnSelf);
  chain.delete = vi.fn(returnSelf);
  chain.eq = vi.fn(returnSelf);
  chain.in = vi.fn(returnSelf);
  chain.order = vi.fn(returnSelf);
  chain.limit = vi.fn(returnSelf);
  chain.maybeSingle = vi.fn(async () => result);
  chain.single = vi.fn(async () => result);
  chain.then = (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

function collectFiles(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      results.push(...collectFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      results.push(full);
    }
  }
  return results;
}

describe('Supabase Persistence & Architecture Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok', user: { id: SUPER_ADMIN.authId } } },
      error: null,
    });
  });

  it('rejects with mapped message on failed insert (42501 / 23505) and never resolves success', async () => {
    mockFrom.mockImplementation(() =>
      makeChain({
        data: null,
        error: { code: '42501', message: 'new row violates row-level security policy' },
      })
    );

    await expect(
      supabaseDataApi.saveCourse(
        {
          collegeId: 1,
          programmeLevelId: 1,
          courseCode: 'BCA',
          courseName: 'BCA',
          durationSemesters: 6,
          isActive: true,
        },
        SUPER_ADMIN
      )
    ).rejects.toThrow(/do not have access/i);

    mockFrom.mockImplementation(() =>
      makeChain({
        data: null,
        error: { code: '23505', message: 'duplicate key value violates unique constraint' },
      })
    );

    await expect(
      supabaseDataApi.saveCourse(
        {
          collegeId: 1,
          programmeLevelId: 1,
          courseCode: 'BCA',
          courseName: 'BCA',
          durationSemesters: 6,
          isActive: true,
        },
        SUPER_ADMIN
      )
    ).rejects.toThrow(/already exists/i);
  });

  it('rejects with explicit access/missing message when update affects zero rows', async () => {
    mockFrom.mockImplementation(() => makeChain({ data: [], error: null }));

    await expect(
      supabaseDataApi.saveCourse(
        {
          id: 42,
          collegeId: 1,
          programmeLevelId: 1,
          courseCode: 'BCA',
          courseName: 'BCA Updated',
          durationSemesters: 6,
          isActive: true,
        },
        SUPER_ADMIN
      )
    ).rejects.toThrow('You do not have access to this, or the record no longer exists');
  });

  it('returns DB-generated row on successful insert and propagates error on zero-row preferences save', async () => {
    mockFrom.mockImplementation(() =>
      makeChain({
        data: [
          {
            id: 101,
            college_id: 1,
            programme_level_id: 1,
            course_code: 'MSC',
            course_name: 'Master of Science',
            duration_years: 2,
            total_semesters: 4,
            is_active: true,
          },
        ],
        error: null,
      })
    );

    const saved = await supabaseDataApi.saveCourse(
      {
        collegeId: 1,
        programmeLevelId: 1,
        courseCode: 'MSC',
        courseName: 'Master of Science',
        durationSemesters: 4,
        isActive: true,
      },
      SUPER_ADMIN
    );
    expect(saved.id).toBe(101);
    expect(saved.courseCode).toBe('MSC');

    const mappedId = registerUuidMapping(SUPER_ADMIN.authId!);
    mockFrom.mockImplementation(() => makeChain({ data: [], error: null }));
    await expect(
      notificationService.savePreferences(mappedId, { marksSubmitted: false })
    ).rejects.toThrow('You do not have access to this, or the record no longer exists');
  });

  it('ensures no React component directly imports @supabase/supabase-js or src/lib/supabase', () => {
    const cwd = process.cwd();
    const files = [
      ...collectFiles(path.join(cwd, 'src', 'components'), ['.ts', '.tsx']),
      ...collectFiles(path.join(cwd, 'src', 'features'), ['.ts', '.tsx']),
    ].filter((f) => !f.endsWith('diagnosticsService.ts'));

    const violations: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (
        /from\s+['"]@supabase\/supabase-js['"]/.test(content) ||
        /from\s+['"]@\/src\/lib\/supabase['"]/.test(content) ||
        /from\s+['"]\.\.?\/.*lib\/supabase['"]/.test(content)
      ) {
        violations.push(path.relative(cwd, file));
      }
    }
    expect(violations).toEqual([]);
  });

  it('ensures localStorage/sessionStorage are never used for business data outside uiStore.ts', () => {
    const cwd = process.cwd();
    const files = collectFiles(path.join(cwd, 'src'), ['.ts', '.tsx']);
    const allowed = new Set([path.normalize('src/store/uiStore.ts')]);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.normalize(path.relative(cwd, file));
      if (allowed.has(rel)) continue;
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i].trim();
        if (line.startsWith('//') || line.startsWith('*')) continue;
        if (/\b(localStorage|sessionStorage)\b/.test(line)) {
          violations.push(`${rel}:${i + 1}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('ensures zero legacy schema identifiers remain in src/', () => {
    const cwd = process.cwd();
    const files = collectFiles(path.join(cwd, 'src'), ['.ts', '.tsx']);
    const legacyPattern =
      /\b(faculty_profiles|user_profile_media|profile_media_kind_enum|scope_record_id|responsibility_type)\b/;
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.normalize(path.relative(cwd, file));
      const content = fs.readFileSync(file, 'utf8');
      if (legacyPattern.test(content)) {
        violations.push(rel);
      }
    }
    expect(violations).toEqual([]);
  });
});
