import { describe, expect, it } from 'vitest';
import {
  ScopeForbiddenError,
  ScopeNotFoundError,
  ScopeValidationError,
  scopeService,
} from '../scopeService';
import {
  canCreateAllRoles,
  canCreateRole,
  getCreatableRoles,
} from '@/src/lib/permissions';
import type { AuthUser, Course } from '@/src/types';

function makeUser(overrides: Partial<AuthUser>): AuthUser {
  return {
    id: 1,
    collegeId: 1,
    username: 'user',
    email: 'user@example.edu',
    fullName: 'Test User',
    designation: 'Faculty',
    department: 'Academics',
    employeeCode: 'EMP-001',
    accountStatus: 'active',
    mustChangePassword: false,
    roles: ['FACULTY'],
    effectiveRoles: ['FACULTY'],
    permissions: [],
    scopes: [],
    lastLoginAt: null,
    ...overrides,
  };
}

const superAdmin = makeUser({
  id: 1,
  username: 'superadmin',
  email: 'superadmin@example.edu',
  roles: ['SUPER_ADMIN'],
  effectiveRoles: ['SUPER_ADMIN'],
  scopes: [],
});

const bcaAdmin = makeUser({
  id: 2,
  username: 'admin.bca',
  email: 'admin.bca@example.edu',
  roles: ['COLLEGE_ADMIN'],
  effectiveRoles: ['COLLEGE_ADMIN'],
  scopes: [
    {
      id: 10,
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

const mcaAdmin = makeUser({
  id: 3,
  username: 'admin.mca',
  email: 'admin.mca@example.edu',
  roles: ['COLLEGE_ADMIN'],
  effectiveRoles: ['COLLEGE_ADMIN'],
  scopes: [
    {
      id: 11,
      userId: 3,
      scopeType: 'course',
      scopeRecordId: 2,
      scopeLabel: 'MCA',
      accessLevel: 'WRITE',
      validFrom: '2026-01-01',
      validTo: null,
      isActive: true,
    },
  ],
});

const crossCourseFaculty = makeUser({
  id: 4,
  username: 'incharge',
  email: 'incharge@example.edu',
  roles: ['SUBJECT_INCHARGE'],
  effectiveRoles: ['SUBJECT_INCHARGE'],
  scopes: [
    {
      id: 12,
      userId: 4,
      scopeType: 'course',
      scopeRecordId: 1,
      scopeLabel: 'BCA',
      accessLevel: 'WRITE',
      validFrom: '2026-01-01',
      validTo: null,
      isActive: true,
    },
    {
      id: 13,
      userId: 4,
      scopeType: 'course',
      scopeRecordId: 2,
      scopeLabel: 'MCA',
      accessLevel: 'WRITE',
      validFrom: '2026-01-01',
      validTo: null,
      isActive: true,
    },
  ],
});

const courses: Course[] = [
  { id: 1, collegeId: 1, programmeLevelId: 1, courseCode: 'BCA', courseName: 'Bachelor of Computer Applications', durationSemesters: 6, isActive: true },
  { id: 2, collegeId: 1, programmeLevelId: 2, courseCode: 'MCA', courseName: 'Master of Computer Applications', durationSemesters: 4, isActive: true },
  { id: 3, collegeId: 1, programmeLevelId: 1, courseCode: 'BBA', courseName: 'Bachelor of Business Administration', durationSemesters: 6, isActive: true },
];

describe('Course Scoping & Permissions', () => {
  it('SUPER_ADMIN returns ALL course IDs and sees all courses', () => {
    expect(scopeService.getAllowedCourseIds(superAdmin)).toBe('ALL');
    expect(scopeService.isSuperAdmin(superAdmin)).toBe(true);
    expect(scopeService.filterByCourse(superAdmin, courses, (c) => c.id)).toHaveLength(3);
  });

  it('Single-course admins only see their assigned course', () => {
    expect(scopeService.getAllowedCourseIds(bcaAdmin)).toEqual([1]);
    expect(scopeService.isCourseInScope(bcaAdmin, 1)).toBe(true);
    expect(scopeService.isCourseInScope(bcaAdmin, 2)).toBe(false);
    expect(scopeService.filterByCourse(bcaAdmin, courses, (c) => c.id).map((c) => c.id)).toEqual([1]);

    expect(scopeService.getAllowedCourseIds(mcaAdmin)).toEqual([2]);
    expect(scopeService.isCourseInScope(mcaAdmin, 2)).toBe(true);
    expect(scopeService.isCourseInScope(mcaAdmin, 1)).toBe(false);
  });

  it('COLLEGE_ADMIN with zero course scopes is denied by default', () => {
    const zeroScope = makeUser({
      id: 99,
      roles: ['COLLEGE_ADMIN'],
      effectiveRoles: ['COLLEGE_ADMIN'],
      scopes: [],
    });
    expect(scopeService.getAllowedCourseIds(zeroScope)).toEqual([]);
    expect(scopeService.hasNoCourseScope(zeroScope)).toBe(true);
    expect(scopeService.isCourseInScope(zeroScope, 1)).toBe(false);
    expect(scopeService.filterByCourse(zeroScope, courses, (c) => c.id)).toEqual([]);
  });

  it('assertCourseInScope throws ScopeNotFoundError (404) for out-of-scope course and ScopeForbiddenError when unassigned', () => {
    expect(() => scopeService.assertCourseInScope(bcaAdmin, 2, 'Course')).toThrowError(
      ScopeNotFoundError
    );

    const zeroScope = makeUser({ id: 98, roles: ['COLLEGE_ADMIN'], scopes: [] });
    expect(() => scopeService.assertCourseInScope(zeroScope, 1, 'Course')).toThrowError(
      ScopeForbiddenError
    );
  });

  it('detects cross-course users and enforces user visibility rules', () => {
    expect(scopeService.isCrossCourseUser(crossCourseFaculty)).toBe(true);
    expect(scopeService.isCrossCourseUser(bcaAdmin)).toBe(false);
    expect(scopeService.isUserVisibleToAdmin(superAdmin, bcaAdmin)).toBe(false);
    expect(scopeService.isUserVisibleToAdmin(mcaAdmin, bcaAdmin)).toBe(false);
    expect(scopeService.isUserVisibleToAdmin(bcaAdmin, superAdmin)).toBe(true);
  });

  it('validates role and scope assignment rules', () => {
    expect(() =>
      scopeService.validateAssignedScopes(superAdmin, ['COLLEGE_ADMIN'], [])
    ).toThrowError(ScopeValidationError);

    expect(() =>
      scopeService.validateAssignedScopes(superAdmin, ['COLLEGE_ADMIN'], [
        { scopeType: 'course', scopeRecordId: 1, isActive: true },
        { scopeType: 'course', scopeRecordId: 2, isActive: true },
      ])
    ).toThrowError(ScopeValidationError);

    expect(() =>
      scopeService.validateAssignedScopes(superAdmin, ['SUPER_ADMIN'], [
        { scopeType: 'course', scopeRecordId: 1, isActive: true },
      ])
    ).toThrowError(ScopeValidationError);

    expect(() =>
      scopeService.validateAssignedScopes(bcaAdmin, ['SUPER_ADMIN'], [])
    ).toThrowError(ScopeForbiddenError);
  });

  it('enforces the strict user creation matrix across all roles', () => {
    expect(getCreatableRoles(['SUPER_ADMIN'])).toEqual(['COLLEGE_ADMIN']);
    expect(canCreateRole(['SUPER_ADMIN'], 'COLLEGE_ADMIN')).toBe(true);
    expect(canCreateRole(['SUPER_ADMIN'], 'FACULTY')).toBe(false);
    expect(canCreateRole(['SUPER_ADMIN'], 'ACADEMIC_COORDINATOR')).toBe(false);
    expect(canCreateRole(['SUPER_ADMIN'], 'SUBJECT_INCHARGE')).toBe(false);
    expect(canCreateRole(['SUPER_ADMIN'], 'SUPER_ADMIN')).toBe(false);
    expect(canCreateAllRoles(['SUPER_ADMIN'], ['COLLEGE_ADMIN', 'FACULTY'])).toBe(false);

    expect(getCreatableRoles(['COLLEGE_ADMIN'])).toEqual([
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
      'FACULTY',
    ]);
    expect(canCreateRole(['COLLEGE_ADMIN'], 'COLLEGE_ADMIN')).toBe(false);
    expect(canCreateRole(['COLLEGE_ADMIN'], 'SUPER_ADMIN')).toBe(false);
    expect(canCreateRole(['COLLEGE_ADMIN'], 'ACADEMIC_COORDINATOR')).toBe(true);
    expect(canCreateRole(['COLLEGE_ADMIN'], 'SUBJECT_INCHARGE')).toBe(true);
    expect(canCreateRole(['COLLEGE_ADMIN'], 'FACULTY')).toBe(true);

    expect(getCreatableRoles(['ACADEMIC_COORDINATOR'])).toEqual([]);
    expect(getCreatableRoles(['SUBJECT_INCHARGE'])).toEqual([]);
    expect(getCreatableRoles(['FACULTY'])).toEqual([]);
  });
});
