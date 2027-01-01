import { applyEffectiveAssignments } from '@/src/lib/permissions';
import type {
  AuthUser,
  RoleCode,
  ScopeType,
  UserDataScope,
} from '@/src/types';

export const NO_COURSE_ASSIGNED_MESSAGE =
  'No course is assigned to your account. Contact the Super Admin.';

export class ScopeError extends Error {
  public readonly statusCode: 403 | 404 | 422;
  public readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR';

  constructor(
    statusCode: 403 | 404 | 422,
    code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR',
    message: string
  ) {
    super(message);
    this.name = 'ScopeError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ScopeNotFoundError extends ScopeError {
  constructor(message = 'Resource not found in your assigned course.') {
    super(404, 'NOT_FOUND', message);
    this.name = 'ScopeNotFoundError';
  }
}

export class ScopeForbiddenError extends ScopeError {
  constructor(message = 'You do not have access to this course.') {
    super(403, 'FORBIDDEN', message);
    this.name = 'ScopeForbiddenError';
  }
}

export class ScopeValidationError extends ScopeError {
  constructor(message: string) {
    super(422, 'VALIDATION_ERROR', message);
    this.name = 'ScopeValidationError';
  }
}

export function isScopeActiveNow(scope: UserDataScope): boolean {
  if (!scope.isActive) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (scope.validFrom && scope.validFrom > today) return false;
  if (scope.validTo && scope.validTo < today) return false;
  return true;
}

export interface ScopeDraftInput {
  scopeType: ScopeType;
  scopeRecordId: number;
  scopeLabel?: string;
  accessLevel?: 'READ' | 'WRITE' | 'ADMIN';
  validFrom?: string | null;
  validTo?: string | null;
  isActive?: boolean;
}

export function resolveFreshUser(
  userOrId: AuthUser | number | null | undefined | Record<string, unknown>
): AuthUser | null {
  if (userOrId === null || userOrId === undefined) return null;
  if (typeof userOrId === 'object' && userOrId !== null) {
    return structuredClone(userOrId as AuthUser);
  }
  return null;
}

function resolveScopeCourseIds(scope: ScopeDraftInput): number[] {
  const recId = Number(scope.scopeRecordId);
  if (!Number.isFinite(recId) || recId <= 0) return [];
  return scope.scopeType === 'course' ? [recId] : [];
}

export function getAllowedCourseIds(
  user: AuthUser | number | null | undefined | Record<string, unknown>
): 'ALL' | number[] {
  const fresh = resolveFreshUser(user);
  if (!fresh) return [];
  if (fresh.roles.includes('SUPER_ADMIN')) {
    return 'ALL';
  }

  const courseIds = new Set<number>();
  for (const s of fresh.scopes) {
    if (s.scopeType === 'course' && isScopeActiveNow(s)) {
      courseIds.add(s.scopeRecordId);
    }
  }
  return Array.from(courseIds).sort((a, b) => a - b);
}

export function isSuperAdmin(
  user: AuthUser | number | null | undefined | Record<string, unknown>
): boolean {
  const fresh = resolveFreshUser(user);
  return Boolean(fresh?.roles.includes('SUPER_ADMIN'));
}

export function isCollegeAdminUser(
  user: AuthUser | number | null | undefined | Record<string, unknown>
): boolean {
  const fresh = resolveFreshUser(user);
  return Boolean(fresh?.roles.includes('COLLEGE_ADMIN'));
}

export function hasNoCourseScope(
  user: AuthUser | number | null | undefined | Record<string, unknown>
): boolean {
  const fresh = resolveFreshUser(user);
  if (!fresh) return true;
  if (fresh.roles.includes('SUPER_ADMIN')) return false;
  const allowed = getAllowedCourseIds(fresh);
  return Array.isArray(allowed) && allowed.length === 0;
}

export function isCourseInScope(
  user: AuthUser | number | null | undefined | Record<string, unknown>,
  courseId: number | null | undefined
): boolean {
  if (courseId === null || courseId === undefined) return false;
  const allowed = getAllowedCourseIds(user);
  if (allowed === 'ALL') return true;
  return allowed.includes(courseId);
}

export function assertCourseInScope(
  user: AuthUser | number | null | undefined | Record<string, unknown>,
  courseId: number | null | undefined,
  entityName = 'Resource'
): void {
  const allowed = getAllowedCourseIds(user);
  if (allowed === 'ALL') return;
  if (allowed.length === 0) {
    throw new ScopeForbiddenError(NO_COURSE_ASSIGNED_MESSAGE);
  }
  if (courseId === null || courseId === undefined || !allowed.includes(courseId)) {
    throw new ScopeNotFoundError(`${entityName} not found in your assigned course.`);
  }
}

export function assertScopeCanWrite(
  user: AuthUser | number | null | undefined | Record<string, unknown>,
  courseId: number | null | undefined,
  entityName = 'Resource'
): void {
  assertCourseInScope(user, courseId, entityName);
}

export function filterCoursesByScope<
  T extends { id: number; isActive?: boolean }
>(
  courses: T[],
  user: AuthUser | number | null | undefined | Record<string, unknown>
): T[] {
  const allowed = getAllowedCourseIds(user);
  if (allowed === 'ALL') return courses;
  const allowedSet = new Set(allowed);
  return courses.filter((c) => allowedSet.has(c.id));
}

export function getUserCourseIds(user: AuthUser): number[] {
  const allowed = getAllowedCourseIds(user);
  return allowed === 'ALL' ? [] : allowed;
}

export function getManagedUserIds(
  _adminUser: AuthUser | number | null | undefined | Record<string, unknown>
): number[] | null {
  return null;
}

export function isUserVisibleToAdmin(
  targetUser: AuthUser,
  adminUser: AuthUser | number | null | undefined | Record<string, unknown>
): boolean {
  if (isSuperAdmin(adminUser)) return true;
  if (targetUser.roles.includes('SUPER_ADMIN')) return false;
  const allowed = getAllowedCourseIds(adminUser);
  if (allowed === 'ALL') return true;
  if (allowed.length === 0) return false;

  const allowedSet = new Set(allowed);
  const targetCourses = getUserCourseIds(targetUser);
  return targetCourses.some((cid) => allowedSet.has(cid));
}

export function validateAssignedScopes(
  actor: AuthUser | number | null | undefined | Record<string, unknown>,
  roles: RoleCode[],
  scopes: ScopeDraftInput[]
): void {
  const freshActor = resolveFreshUser(actor);
  if (!freshActor) {
    throw new ScopeForbiddenError('Authentication context required.');
  }

  const actorIsSuper = freshActor.roles.includes('SUPER_ADMIN');
  const assignsSuper = roles.includes('SUPER_ADMIN');
  const assignsCollegeAdmin = roles.includes('COLLEGE_ADMIN');

  if (assignsSuper && !actorIsSuper) {
    throw new ScopeForbiddenError('Only a Super Admin can grant the Super Admin role.');
  }

  if (assignsCollegeAdmin && !actorIsSuper) {
    throw new ScopeForbiddenError('Only a Super Admin can create or edit a College Admin.');
  }

  const activeCourseScopes = scopes.filter(
    (s) => s.scopeType === 'course' && (s.isActive ?? true)
  );

  if (assignsCollegeAdmin) {
    if (activeCourseScopes.length !== 1) {
      throw new ScopeValidationError(
        'A College Admin must be assigned to exactly 1 active course.'
      );
    }
  }

  if (assignsSuper && scopes.some((s) => s.scopeType === 'course' && s.isActive)) {
    throw new ScopeValidationError(
      'A Super Admin cannot be restricted to a course scope.'
    );
  }

  if (!actorIsSuper) {
    const allowed = getAllowedCourseIds(freshActor);
    if (allowed !== 'ALL') {
      if (allowed.length === 0) {
        throw new ScopeForbiddenError(NO_COURSE_ASSIGNED_MESSAGE);
      }
      for (const s of scopes) {
        const resolvedCourses = resolveScopeCourseIds(s);
        if (
          resolvedCourses.length === 0 ||
          resolvedCourses.some((cid) => !allowed.includes(cid))
        ) {
          throw new ScopeForbiddenError(
            'You can only grant academic scopes within your assigned course.'
          );
        }
      }
    }
  }
}

export interface PortalScopeSummary {
  isSuperAdmin: boolean;
  isSingleCourse: boolean;
  isMultiCourse: boolean;
  allowedCourseIds: 'ALL' | number[];
  courseId: number | null;
  courseCode: string | null;
  courseName: string | null;
  programmeLevelId: number | null;
  courseCount: number;
}

export function getPortalScopeSummary(
  user: AuthUser | number | null | undefined | Record<string, unknown>,
  coursesList?: Array<{
    id: number;
    courseCode: string;
    courseName: string;
    programmeLevelId: number;
  }>
): PortalScopeSummary {
  const allowed = getAllowedCourseIds(user);
  const courses = coursesList ?? [];
  const superAdmin = isSuperAdmin(user);

  if (allowed === 'ALL') {
    return {
      isSuperAdmin: superAdmin,
      isSingleCourse: false,
      isMultiCourse: true,
      allowedCourseIds: 'ALL',
      courseId: null,
      courseCode: null,
      courseName: null,
      programmeLevelId: null,
      courseCount: courses.length,
    };
  }

  if (allowed.length === 1) {
    const cid = allowed[0];
    const match = courses.find((c) => c.id === cid);
    const fresh = resolveFreshUser(user);
    const scopeMatch = fresh?.scopes.find(
      (s) => s.scopeType === 'course' && s.scopeRecordId === cid && isScopeActiveNow(s)
    );
    return {
      isSuperAdmin: false,
      isSingleCourse: true,
      isMultiCourse: false,
      allowedCourseIds: allowed,
      courseId: cid,
      courseCode: match?.courseCode ?? scopeMatch?.scopeLabel ?? null,
      courseName: match?.courseName ?? scopeMatch?.scopeLabel ?? null,
      programmeLevelId: match?.programmeLevelId ?? null,
      courseCount: 1,
    };
  }

  return {
    isSuperAdmin: false,
    isSingleCourse: false,
    isMultiCourse: allowed.length > 1,
    allowedCourseIds: allowed,
    courseId: null,
    courseCode: null,
    courseName: null,
    programmeLevelId: null,
    courseCount: allowed.length,
  };
}

export function filterByCourse<T>(
  user: AuthUser | number | null | undefined | Record<string, unknown>,
  items: T[],
  getCourseId: (item: T) => number | null | undefined
): T[] {
  const allowed = getAllowedCourseIds(user);
  if (allowed === 'ALL') return items;
  if (allowed.length === 0) return [];
  const allowedSet = new Set(allowed);
  return items.filter((item) => {
    const cid = getCourseId(item);
    return cid !== null && cid !== undefined && allowedSet.has(cid);
  });
}

export function isCrossCourseUser(
  targetUser: AuthUser,
  actor?: AuthUser | number | null | undefined | Record<string, unknown>
): boolean {
  const targetCourses = getUserCourseIds(targetUser);
  if (targetCourses.length > 1) return true;
  if (!actor) return false;
  const allowed = getAllowedCourseIds(actor);
  if (allowed === 'ALL') return false;
  const allowedSet = new Set(allowed);
  return targetCourses.some((cid) => !allowedSet.has(cid));
}

export const scopeService = {
  NO_COURSE_ASSIGNED_MESSAGE,
  getAllowedCourseIds,
  isSuperAdmin,
  isCollegeAdminUser,
  hasNoCourseScope,
  isCourseInScope,
  assertCourseInScope,
  assertScopeCanWrite,
  filterCoursesByScope,
  filterByCourse,
  isCrossCourseUser,
  getUserCourseIds,
  getManagedUserIds,
  isUserVisibleToAdmin,
  validateAssignedScopes,
  getPortalScopeSummary,
  resolveFreshUser,
};
