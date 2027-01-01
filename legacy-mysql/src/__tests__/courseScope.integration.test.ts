import { describe, expect, it } from 'vitest';
import {
  deriveCourseIdsForScopesAndAssignments,
  getAllowedCourseIds,
  hasNoCourseScope,
  isCourseAllowed,
  assertCourseAllowed,
  whereCourse,
  validateRoleAndScopesServer,
  type FreshPrincipal,
  type PrincipalAssignment,
  type QueryExecutor,
} from '../middleware/courseScope.js';
import { AppError } from '../utils/response.js';

describe('Server Course Scope Middleware & Invariants', () => {
  const superAdminPrincipal: FreshPrincipal = {
    userId: 1,
    collegeId: 1,
    username: 'superadmin',
    fullName: 'Super Admin',
    accountStatus: 'active',
    roles: ['SUPER_ADMIN'],
    permissions: [],
    scopes: [],
    assignments: [],
    resolvedCourseIds: 'ALL',
  };

  const bcaAdminPrincipal: FreshPrincipal = {
    userId: 2,
    collegeId: 1,
    username: 'admin',
    fullName: 'Dr. Sunita Kulkarni',
    accountStatus: 'active',
    roles: ['COLLEGE_ADMIN'],
    permissions: [],
    scopes: [
      {
        id: 1,
        userId: 2,
        scopeType: 'course',
        scopeRecordId: 1,
        scopeLabel: 'BCA Course Scope',
        accessLevel: 'WRITE',
        validFrom: '2024-01-01',
        validTo: null,
        isActive: true,
      },
    ],
    assignments: [],
    resolvedCourseIds: [1],
  };

  const zeroScopeAdminPrincipal: FreshPrincipal = {
    userId: 99,
    collegeId: 1,
    username: 'unassigned',
    fullName: 'Unassigned Admin',
    accountStatus: 'active',
    roles: ['COLLEGE_ADMIN'],
    permissions: [],
    scopes: [],
    assignments: [],
    resolvedCourseIds: [],
  };

  describe('1. Scope Matrix & Permissions', () => {
    it('SUPER_ADMIN returns ALL course IDs', () => {
      expect(getAllowedCourseIds(superAdminPrincipal)).toBe('ALL');
      expect(isCourseAllowed(superAdminPrincipal, 1)).toBe(true);
      expect(isCourseAllowed(superAdminPrincipal, 2)).toBe(true);
      expect(isCourseAllowed(superAdminPrincipal, 999)).toBe(true);
      expect(hasNoCourseScope(superAdminPrincipal)).toBe(false);
    });

    it('COLLEGE_ADMIN is strictly bounded to their assigned single course', () => {
      expect(getAllowedCourseIds(bcaAdminPrincipal)).toEqual([1]);
      expect(isCourseAllowed(bcaAdminPrincipal, 1)).toBe(true);
      expect(isCourseAllowed(bcaAdminPrincipal, 2)).toBe(false);
      expect(isCourseAllowed(bcaAdminPrincipal, 3)).toBe(false);
      expect(hasNoCourseScope(bcaAdminPrincipal)).toBe(false);
    });

    it('COLLEGE_ADMIN with 0 course scopes is denied by default', () => {
      expect(getAllowedCourseIds(zeroScopeAdminPrincipal)).toEqual([]);
      expect(hasNoCourseScope(zeroScopeAdminPrincipal)).toBe(true);
      expect(isCourseAllowed(zeroScopeAdminPrincipal, 1)).toBe(false);
    });
  });

  describe('2. SQL Builder whereCourse', () => {
    it('generates 1 = 1 for SUPER_ADMIN with empty params', () => {
      const clause = whereCourse(superAdminPrincipal, 'course_id');
      expect(clause.sql).toBe('1 = 1');
      expect(clause.params).toEqual([]);
    });

    it('generates exact course_id = ? parameter for single-course admin', () => {
      const clause = whereCourse(bcaAdminPrincipal, 'c.id');
      expect(clause.sql).toBe('c.id = ?');
      expect(clause.params).toEqual([1]);
    });

    it('generates 1 = 0 for 0-course College Admin', () => {
      const clause = whereCourse(zeroScopeAdminPrincipal, 'course_id');
      expect(clause.sql).toBe('1 = 0');
      expect(clause.params).toEqual([]);
    });

    it('rejects invalid column expressions to protect SQL injection', () => {
      expect(() => {
        whereCourse(bcaAdminPrincipal, 'course_id; DROP TABLE users; --');
      }).toThrowError(/Invalid SQL column expression/);
    });
  });

  describe('3. Out-of-Scope Access Must Return NOT_FOUND 404 (Never 403 or Data)', () => {
    it('assertCourseAllowed throws AppError 404 NOT_FOUND for out-of-scope course', () => {
      expect(() => {
        assertCourseAllowed(bcaAdminPrincipal, 2, 'Course');
      }).toThrowError(AppError);

      try {
        assertCourseAllowed(bcaAdminPrincipal, 2, 'Student');
      } catch (err: unknown) {
        expect((err as AppError).statusCode).toBe(404);
        expect((err as AppError).code).toBe('NOT_FOUND');
      }
    });

    it('assertCourseAllowed succeeds for in-scope course', () => {
      expect(() => {
        assertCourseAllowed(bcaAdminPrincipal, 1, 'Student');
      }).not.toThrow();
    });
  });

  describe('4. Scope Validation Rules 422', () => {
    const mockExec: QueryExecutor = async <T = Record<string, unknown>>(): Promise<T[]> => {
      return [{ id: 1, is_active: 1 }] as T[];
    };

    it('throws 422 VALIDATION_ERROR when COLLEGE_ADMIN does not have exactly 1 active course scope', async () => {
      await expect(
        validateRoleAndScopesServer(superAdminPrincipal, ['COLLEGE_ADMIN'], [], mockExec)
      ).rejects.toThrowError(AppError);

      try {
        await validateRoleAndScopesServer(superAdminPrincipal, ['COLLEGE_ADMIN'], [], mockExec);
      } catch (err: unknown) {
        expect((err as AppError).statusCode).toBe(422);
        expect((err as AppError).code).toBe('VALIDATION_ERROR');
      }

      const twoCourseScopes = [
        { scopeType: 'course', scopeRecordId: 1, isActive: true },
        { scopeType: 'course', scopeRecordId: 2, isActive: true },
      ];
      await expect(
        validateRoleAndScopesServer(superAdminPrincipal, ['COLLEGE_ADMIN'], twoCourseScopes, mockExec)
      ).rejects.toThrowError(AppError);
    });

    it('throws 422 VALIDATION_ERROR when SUPER_ADMIN is given course scopes', async () => {
      const courseScope = [
        { scopeType: 'course', scopeRecordId: 1, isActive: true },
      ];
      await expect(
        validateRoleAndScopesServer(superAdminPrincipal, ['SUPER_ADMIN'], courseScope, mockExec)
      ).rejects.toThrowError(AppError);
    });

    it('accepts valid COLLEGE_ADMIN with exactly 1 active course scope', async () => {
      const validScope = [
        { scopeType: 'course', scopeRecordId: 1, isActive: true },
      ];
      await expect(
        validateRoleAndScopesServer(superAdminPrincipal, ['COLLEGE_ADMIN'], validScope, mockExec)
      ).resolves.toBeUndefined();
    });
  });

  describe('5. Fresh DB Scope Resolution (deriveCourseIdsForScopesAndAssignments)', () => {
    const dummyExec: QueryExecutor = async () => [];

    it('resolves directly from course scopes for COLLEGE_ADMIN', async () => {
      const scopes = [
        {
          id: 1,
          userId: 2,
          scopeType: 'course',
          scopeRecordId: 1,
          scopeLabel: 'BCA',
          accessLevel: 'WRITE' as const,
          validFrom: '2024-01-01',
          validTo: null,
          isActive: true,
        },
      ];
      const result = await deriveCourseIdsForScopesAndAssignments(
        ['COLLEGE_ADMIN'],
        scopes,
        [],
        dummyExec
      );
      expect(result).toEqual([1]);
    });

    it('unions active assignments for FACULTY and incharge', async () => {
      const assignments: PrincipalAssignment[] = [
        { offeringId: 10, courseId: 1, isFaculty: true, isSubjectIncharge: false },
        { offeringId: 20, courseId: 3, isFaculty: false, isSubjectIncharge: true },
      ];
      const result = await deriveCourseIdsForScopesAndAssignments(
        ['FACULTY', 'SUBJECT_INCHARGE'],
        [],
        assignments,
        dummyExec
      );
      expect(result).toEqual([1, 3]);
    });
  });
});
