import type { NextFunction, Request, Response } from 'express';
import type { ExecuteValues } from 'mysql2';
import { pool } from '../config/db.js';
import type { AuthenticatedPrincipal } from './auth.js';
import { AppError, sendError } from '../utils/response.js';

export const NO_COURSE_ASSIGNED_MESSAGE =
  'No course is assigned to your account. Contact the Super Admin.';

export type QueryExecutor = <T = Record<string, unknown>>(
  sql: string,
  params?: ExecuteValues[]
) => Promise<T[]>;

export const defaultQueryExecutor: QueryExecutor = async <T = Record<string, unknown>>(
  sql: string,
  params: ExecuteValues[] = []
): Promise<T[]> => {
  const [rows] = await pool.execute(sql, params);
  return rows as T[];
};

export interface PrincipalAssignment {
  offeringId: number;
  courseId: number;
  isFaculty: boolean;
  isSubjectIncharge: boolean;
}

export interface FreshPrincipal extends AuthenticatedPrincipal {
  accountStatus: string;
  mustChangePassword?: boolean;
  assignments: PrincipalAssignment[];
  resolvedCourseIds: number[];
}

export interface ScopeInput {
  scopeType: string;
  scopeRecordId: number;
  accessLevel?: 'READ' | 'WRITE';
  isActive?: boolean;
}

/**
 * Resolves fresh roles, permissions, active data scopes, and active faculty assignments
 * from the database so stale JWT claims can never bypass course revocation or edits.
 */
export async function resolveFreshPrincipal(
  userId: number,
  exec: QueryExecutor = defaultQueryExecutor
): Promise<FreshPrincipal | null> {
  const userRows = await exec<{
    id: number;
    college_id: number | null;
    username: string;
    full_name: string;
    account_status: string;
    must_change_password?: number;
  }>(
    `SELECT id, college_id, username, full_name, account_status, must_change_password
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [userId]
  );
  if (userRows.length === 0) return null;
  const user = userRows[0];

  const roleRows = await exec<{ role_code: string }>(
    `SELECT r.role_code
     FROM user_roles ur
     INNER JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = ?`,
    [userId]
  );
  const roles = roleRows.map((r) => r.role_code);

  const permRows = await exec<{ perm_code?: string; permission_code?: string }>(
    `SELECT DISTINCT p.permission_code AS perm_code
     FROM user_roles ur
     INNER JOIN role_permissions rp ON rp.role_id = ur.role_id
     INNER JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = ?`,
    [userId]
  );
  const permissions = permRows
    .map((p) => p.perm_code ?? p.permission_code ?? '')
    .filter(Boolean);

  const scopeRows = await exec<{
    scope_type: string;
    scope_record_id: number;
    access_level: 'READ' | 'WRITE';
  }>(
    `SELECT scope_type, scope_record_id, access_level
     FROM user_data_scopes
     WHERE user_id = ?
       AND is_active = 1
       AND valid_from <= CURDATE()
       AND (valid_to IS NULL OR valid_to >= CURDATE())`,
    [userId]
  );
  const scopes = scopeRows.map((s) => ({
    scopeType: s.scope_type,
    scopeRecordId: Number(s.scope_record_id),
    accessLevel: s.access_level,
  }));

  const assignmentRows = await exec<{
    offering_id: number;
    course_id: number;
    is_faculty: number;
    is_subject_incharge: number;
  }>(
    `SELECT foa.offering_id, ao.course_id, foa.is_faculty, foa.is_subject_incharge
     FROM faculty_offering_assignments foa
     INNER JOIN academic_offerings ao ON ao.id = foa.offering_id
     WHERE foa.faculty_user_id = ?
       AND foa.is_active = 1
       AND foa.valid_from <= CURDATE()
       AND (foa.valid_to IS NULL OR foa.valid_to >= CURDATE())`,
    [userId]
  );
  const assignments: PrincipalAssignment[] = assignmentRows.map((a) => ({
    offeringId: Number(a.offering_id),
    courseId: Number(a.course_id),
    isFaculty: Boolean(a.is_faculty),
    isSubjectIncharge: Boolean(a.is_subject_incharge),
  }));

  const resolvedCourseIds = await deriveCourseIdsForScopesAndAssignments(
    roles,
    scopes,
    assignments,
    exec
  );

  return {
    userId: Number(user.id),
    collegeId: user.college_id !== null ? Number(user.college_id) : null,
    username: user.username,
    fullName: user.full_name,
    accountStatus: user.account_status,
    mustChangePassword: Boolean(user.must_change_password),
    roles,
    permissions,
    scopes,
    assignments,
    resolvedCourseIds,
  };
}

async function resolveScopeCourseIdsDb(
  scopeType: string,
  scopeRecordId: number,
  exec: QueryExecutor
): Promise<number[]> {
  switch (scopeType) {
    case 'course':
      return [scopeRecordId];
    case 'semester': {
      const rows = await exec<{ course_id: number }>(
        'SELECT course_id FROM semesters WHERE id = ? LIMIT 1',
        [scopeRecordId]
      );
      return rows.map((r) => Number(r.course_id));
    }
    case 'division': {
      const rows = await exec<{ course_id: number }>(
        'SELECT course_id FROM divisions WHERE id = ? LIMIT 1',
        [scopeRecordId]
      );
      return rows.map((r) => Number(r.course_id));
    }
    case 'subject': {
      const rows = await exec<{ course_id: number }>(
        'SELECT course_id FROM subjects WHERE id = ? LIMIT 1',
        [scopeRecordId]
      );
      return rows.map((r) => Number(r.course_id));
    }
    case 'offering': {
      const rows = await exec<{ course_id: number }>(
        'SELECT course_id FROM academic_offerings WHERE id = ? LIMIT 1',
        [scopeRecordId]
      );
      return rows.map((r) => Number(r.course_id));
    }
    case 'year': {
      const rows = await exec<{ course_id: number }>(
        'SELECT DISTINCT course_id FROM academic_offerings WHERE academic_year_id = ?',
        [scopeRecordId]
      );
      return rows.map((r) => Number(r.course_id));
    }
    default:
      return [];
  }
}

export async function deriveCourseIdsForScopesAndAssignments(
  roles: string[],
  scopes: Array<{ scopeType: string; scopeRecordId: number }>,
  assignments: PrincipalAssignment[],
  exec: QueryExecutor
): Promise<number[]> {
  if (roles.includes('SUPER_ADMIN')) return [];

  if (roles.includes('COLLEGE_ADMIN')) {
    const courseIds = new Set<number>();
    for (const s of scopes) {
      if (s.scopeType === 'course') {
        courseIds.add(Number(s.scopeRecordId));
      }
    }
    return Array.from(courseIds).sort((a, b) => a - b);
  }

  const courseIds = new Set<number>();
  for (const s of scopes) {
    if (s.scopeType === 'year') continue;
    const resolved = await resolveScopeCourseIdsDb(s.scopeType, s.scopeRecordId, exec);
    for (const cid of resolved) {
      courseIds.add(cid);
    }
  }
  for (const a of assignments) {
    courseIds.add(a.courseId);
  }
  return Array.from(courseIds).sort((a, b) => a - b);
}

/**
 * Single source of truth on the server:
 * - SUPER_ADMIN: 'ALL'
 * - COLLEGE_ADMIN: course IDs from active course scopes (empty => deny by default)
 * - Other roles: course IDs from active scopes & active offering assignments
 */
export function getAllowedCourseIds(
  principal: AuthenticatedPrincipal | FreshPrincipal | null | undefined
): 'ALL' | number[] {
  if (!principal) return [];
  if (principal.roles.includes('SUPER_ADMIN')) {
    return 'ALL';
  }

  if ('resolvedCourseIds' in principal && Array.isArray(principal.resolvedCourseIds)) {
    return principal.resolvedCourseIds;
  }

  if (principal.roles.includes('COLLEGE_ADMIN')) {
    const ids = new Set<number>();
    for (const s of principal.scopes ?? []) {
      if (s.scopeType === 'course') {
        ids.add(Number(s.scopeRecordId));
      }
    }
    return Array.from(ids).sort((a, b) => a - b);
  }

  const ids = new Set<number>();
  for (const s of principal.scopes ?? []) {
    if (s.scopeType === 'course') {
      ids.add(Number(s.scopeRecordId));
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function hasNoCourseScope(
  principal: AuthenticatedPrincipal | FreshPrincipal | null | undefined
): boolean {
  if (!principal) return false;
  if (principal.roles.includes('SUPER_ADMIN')) return false;
  if (!principal.roles.includes('COLLEGE_ADMIN')) return false;
  const allowed = getAllowedCourseIds(principal);
  return allowed !== 'ALL' && allowed.length === 0;
}

export function isCourseAllowed(
  principal: AuthenticatedPrincipal | FreshPrincipal | null | undefined,
  courseId: number | null | undefined
): boolean {
  if (courseId === null || courseId === undefined) return false;
  const allowed = getAllowedCourseIds(principal);
  if (allowed === 'ALL') return true;
  return allowed.includes(Number(courseId));
}

export function assertCourseAllowed(
  principal: AuthenticatedPrincipal | FreshPrincipal | null | undefined,
  courseId: number | null | undefined,
  resourceLabel = 'Record'
): void {
  if (!isCourseAllowed(principal, courseId)) {
    throw new AppError(404, 'NOT_FOUND', `${resourceLabel} not found.`);
  }
}

export function filterByCourse<T>(
  principal: AuthenticatedPrincipal | FreshPrincipal | null | undefined,
  rows: T[],
  getCourseId: (row: T) => number | null | undefined
): T[] {
  const allowed = getAllowedCourseIds(principal);
  if (allowed === 'ALL') return rows;
  if (allowed.length === 0) return [];
  const allowedSet = new Set(allowed);
  return rows.filter((row) => {
    const cid = getCourseId(row);
    return cid !== null && cid !== undefined && allowedSet.has(Number(cid));
  });
}

export function whereCourse(
  principal: AuthenticatedPrincipal | FreshPrincipal | null | undefined,
  columnExpression: string
): { sql: string; params: number[] } {
  if (!/^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(columnExpression)) {
    throw new Error(`Invalid SQL column expression: ${columnExpression}`);
  }
  const allowed = getAllowedCourseIds(principal);
  if (allowed === 'ALL') {
    return { sql: '1 = 1', params: [] };
  }
  if (allowed.length === 0) {
    return { sql: '1 = 0', params: [] };
  }
  if (allowed.length === 1) {
    return { sql: `${columnExpression} = ?`, params: [allowed[0]] };
  }
  const placeholders = allowed.map(() => '?').join(', ');
  return { sql: `${columnExpression} IN (${placeholders})`, params: [...allowed] };
}

export function enforceCourseScope(
  getCourseIdFromReq: (req: Request) => Promise<number | null | undefined> | number | null | undefined,
  resourceLabel = 'Record'
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = req.principal;
    if (!principal) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return;
    }
    try {
      const courseId = await getCourseIdFromReq(req);
      assertCourseAllowed(principal, courseId, resourceLabel);
      next();
    } catch (err) {
      if (err instanceof AppError) {
        sendError(res, err.statusCode, err.code, err.message);
        return;
      }
      next(err);
    }
  };
}

export function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const principal = req.principal;
  if (!principal) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.');
    return;
  }
  if (!principal.roles.includes('SUPER_ADMIN')) {
    sendError(
      res,
      403,
      'FORBIDDEN',
      'Only the Super Admin can perform this action.'
    );
    return;
  }
  next();
}

export async function getUserCourseIdsDb(
  targetUserId: number,
  exec: QueryExecutor = defaultQueryExecutor
): Promise<number[]> {
  const fresh = await resolveFreshPrincipal(targetUserId, exec);
  if (!fresh) return [];
  if (fresh.roles.includes('SUPER_ADMIN')) return [];
  return fresh.resolvedCourseIds;
}

export async function getManagedUserIdsDb(
  principal: AuthenticatedPrincipal | FreshPrincipal,
  exec: QueryExecutor = defaultQueryExecutor
): Promise<number[] | null> {
  const allowed = getAllowedCourseIds(principal);
  if (allowed === 'ALL') return null;
  if (allowed.length === 0) return [];

  const placeholders = allowed.map(() => '?').join(', ');
  const rows = await exec<{ id: number; roles_csv: string | null }>(
    `SELECT u.id, GROUP_CONCAT(DISTINCT r.role_code) AS roles_csv
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.id
     LEFT JOIN roles r ON r.id = ur.role_id
     GROUP BY u.id`
  );

  const allowedSet = new Set(allowed);
  const managed: number[] = [];
  for (const row of rows) {
    const roleList = (row.roles_csv ?? '').split(',').filter(Boolean);
    if (roleList.includes('SUPER_ADMIN')) continue;
    if (roleList.includes('COLLEGE_ADMIN') && Number(row.id) !== principal.userId) {
      continue;
    }
    const targetCourses = await getUserCourseIdsDb(Number(row.id), exec);
    if (targetCourses.some((cid) => allowedSet.has(cid))) {
      managed.push(Number(row.id));
    }
  }
  void placeholders;
  return managed;
}

export async function validateRoleAndScopesServer(
  actor: AuthenticatedPrincipal | FreshPrincipal,
  roles: string[],
  scopes: ScopeInput[],
  exec: QueryExecutor = defaultQueryExecutor
): Promise<void> {
  if (roles.length === 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'At least one role is required.');
  }

  const actorIsSuper = actor.roles.includes('SUPER_ADMIN');
  const assignsSuper = roles.includes('SUPER_ADMIN');
  const assignsCollegeAdmin = roles.includes('COLLEGE_ADMIN');

  if (!actorIsSuper && (assignsSuper || assignsCollegeAdmin)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the Super Admin can create or edit Super Admin and College Admin accounts.'
    );
  }

  const activeCourseScopes = scopes.filter(
    (s) => s.scopeType === 'course' && s.isActive !== false
  );

  if (assignsCollegeAdmin) {
    if (activeCourseScopes.length !== 1) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'A College Admin must be assigned to exactly 1 active course.'
      );
    }
    const courseRows = await exec<{ id: number; is_active: number }>(
      'SELECT id, is_active FROM courses WHERE id = ? LIMIT 1',
      [activeCourseScopes[0].scopeRecordId]
    );
    if (courseRows.length === 0 || !courseRows[0].is_active) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Selected course for the College Admin is invalid or inactive.'
      );
    }
  }

  if (assignsSuper && activeCourseScopes.length > 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'A Super Admin cannot be restricted to a course scope.'
    );
  }

  if (!actorIsSuper) {
    const allowed = getAllowedCourseIds(actor);
    if (allowed !== 'ALL') {
      if (allowed.length === 0) {
        throw new AppError(403, 'FORBIDDEN', NO_COURSE_ASSIGNED_MESSAGE);
      }
      for (const s of scopes) {
        const resolved = await resolveScopeCourseIdsDb(
          s.scopeType,
          Number(s.scopeRecordId),
          exec
        );
        if (
          resolved.length === 0 ||
          resolved.some((cid) => !allowed.includes(cid))
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'You can only grant academic scopes within your assigned course.'
          );
        }
      }
    }
  }
}
