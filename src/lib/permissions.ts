import type {
  AcademicOffering,
  AuthUser,
  FacultyAllocation,
  PermissionCode,
  RoleCode,
  UserDataScope,
} from '@/src/types';

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Super Admin',
  COLLEGE_ADMIN: 'College Admin',
  ACADEMIC_COORDINATOR: 'Academic Coordinator',
  SUBJECT_INCHARGE: 'Subject In-charge',
  FACULTY: 'Faculty',
};

export const ALL_ROLES: RoleCode[] = [
  'SUPER_ADMIN',
  'COLLEGE_ADMIN',
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY',
];

export const ROLE_PERMISSIONS: Record<RoleCode, PermissionCode[]> = {
  SUPER_ADMIN: [
    'COLLEGE_VIEW',
    'COLLEGE_EDIT',
    'MASTERS_VIEW',
    'MASTERS_CREATE',
    'MASTERS_EDIT',
    'MASTERS_DELETE',
    'USERS_VIEW',
    'USERS_CREATE',
    'USERS_EDIT',
    'USERS_DELETE',
    'ACADEMIC_YEAR_VIEW',
    'ACADEMIC_YEAR_CREATE',
    'ACADEMIC_YEAR_EDIT',
    'ALLOCATION_VIEW',
    'ALLOCATION_CREATE',
    'ALLOCATION_EDIT',
    'ALLOCATION_DELETE',
    'STUDENT_VIEW',
    'STUDENT_CREATE',
    'STUDENT_EDIT',
    'STUDENT_IMPORT',
    'STUDENT_PROMOTE',
    'EXAM_VIEW',
    'EXAM_CREATE',
    'EXAM_EDIT',
    'MARKS_VIEW',
    'MARKS_EDIT',
    'MARKS_IMPORT',
    'MARKS_IMPORT_APPROVE',
    'MARKS_SUBMIT',
    'MARKS_APPROVE',
    'MARKS_REOPEN',
    'RESULTS_VIEW',
    'REPORTS_VIEW',
    'REPORT_EXPORT',
    'AUDIT_VIEW',
    'LOGIN_AUDIT_VIEW',
    'LOGIN_AUDIT_EXPORT',
    'COMMS_VIEW',
    'COMMS_TEST',
    'COMMS_RETRY',
    'SECURITY_SETTINGS_EDIT',
    'CREDENTIALS_RESEND',
    'COLLEGE_PERFORMANCE_VIEW',
  ],
  COLLEGE_ADMIN: [
    'COLLEGE_VIEW',
    'COLLEGE_EDIT',
    'MASTERS_VIEW',
    'MASTERS_CREATE',
    'MASTERS_EDIT',
    'MASTERS_DELETE',
    'USERS_VIEW',
    'USERS_CREATE',
    'USERS_EDIT',
    'USERS_DELETE',
    'ACADEMIC_YEAR_VIEW',
    'ACADEMIC_YEAR_CREATE',
    'ACADEMIC_YEAR_EDIT',
    'ALLOCATION_VIEW',
    'ALLOCATION_CREATE',
    'ALLOCATION_EDIT',
    'ALLOCATION_DELETE',
    'STUDENT_VIEW',
    'STUDENT_CREATE',
    'STUDENT_EDIT',
    'STUDENT_IMPORT',
    'STUDENT_PROMOTE',
    'EXAM_VIEW',
    'EXAM_CREATE',
    'EXAM_EDIT',
    'MARKS_VIEW',
    'MARKS_IMPORT',
    'MARKS_IMPORT_APPROVE',
    'MARKS_APPROVE',
    'MARKS_REOPEN',
    'RESULTS_VIEW',
    'REPORTS_VIEW',
    'REPORT_EXPORT',
    'AUDIT_VIEW',
    'LOGIN_AUDIT_VIEW',
    'LOGIN_AUDIT_EXPORT',
    'COMMS_VIEW',
    'COMMS_RETRY',
    'CREDENTIALS_RESEND',
    'COLLEGE_PERFORMANCE_VIEW',
  ],
  ACADEMIC_COORDINATOR: [
    'ACADEMIC_YEAR_VIEW',
    'ACADEMIC_YEAR_EDIT',
    'ALLOCATION_VIEW',
    'ALLOCATION_CREATE',
    'ALLOCATION_EDIT',
    'STUDENT_VIEW',
    'STUDENT_CREATE',
    'STUDENT_EDIT',
    'STUDENT_IMPORT',
    'STUDENT_PROMOTE',
    'EXAM_VIEW',
    'EXAM_CREATE',
    'EXAM_EDIT',
    'MARKS_VIEW',
    'MARKS_APPROVE',
    'RESULTS_VIEW',
    'REPORTS_VIEW',
    'REPORT_EXPORT',
  ],
  SUBJECT_INCHARGE: [
    'ACADEMIC_YEAR_VIEW',
    'MARKS_VIEW',
    'MARKS_EDIT',
    'MARKS_IMPORT',
    'MARKS_SUBMIT',
    'MARKS_APPROVE',
    'RESULTS_VIEW',
    'REPORTS_VIEW',
    'REPORT_EXPORT',
  ],
  FACULTY: [
    'STUDENT_VIEW',
    'MARKS_VIEW',
    'MARKS_EDIT',
    'MARKS_IMPORT',
    'MARKS_SUBMIT',
    'RESULTS_VIEW',
    'REPORTS_VIEW',
    'REPORT_EXPORT',
  ],
};

export function combinePermissionsForRoles(roles: RoleCode[]): PermissionCode[] {
  const set = new Set<PermissionCode>();
  for (const role of roles) {
    for (const perm of ROLE_PERMISSIONS[role] ?? []) {
      set.add(perm);
    }
  }
  return Array.from(set);
}

/**
 * Enforces the user creation matrix:
 * - SUPER_ADMIN may create only COLLEGE_ADMIN (exactly one course each).
 *   The first Super Admin comes only from bootstrap SQL or the one-time /setup page.
 * - COLLEGE_ADMIN may create only ACADEMIC_COORDINATOR, SUBJECT_INCHARGE, FACULTY.
 * - All other roles may create nobody.
 * Note: Management actions (view, edit, deactivate, unlock, resend) remain unrestricted for Super Admin.
 */
export function getCreatableRoles(actorRoles: RoleCode[]): RoleCode[] {
  if (actorRoles.includes('SUPER_ADMIN')) {
    return ['COLLEGE_ADMIN'];
  }
  if (actorRoles.includes('COLLEGE_ADMIN')) {
    return ['ACADEMIC_COORDINATOR', 'SUBJECT_INCHARGE', 'FACULTY'];
  }
  return [];
}

export function canCreateRole(
  actorRoles: RoleCode[],
  targetRole: RoleCode
): boolean {
  return getCreatableRoles(actorRoles).includes(targetRole);
}

export function canCreateAllRoles(
  actorRoles: RoleCode[],
  targetRoles: RoleCode[]
): boolean {
  if (targetRoles.length === 0) return false;
  return targetRoles.every((role) => canCreateRole(actorRoles, role));
}

export function getEffectiveRoles(user: AuthUser | null): RoleCode[] {
  if (!user) return [];
  const merged = new Set<RoleCode>(user.roles);
  for (const r of user.effectiveRoles ?? []) {
    merged.add(r);
  }
  return Array.from(merged);
}

/**
 * Computes effective roles & assignment offering IDs from active faculty allocations.
 * Active assignments flagged isSubjectIncharge add SUBJECT_INCHARGE to effectiveRoles
 * without mutating account approval permissions (Section 1).
 */
export function applyEffectiveAssignments(
  user: AuthUser,
  activeAllocations: FacultyAllocation[]
): AuthUser {
  const mine = activeAllocations.filter(
    (a) => a.facultyUserId === user.id && a.isActive
  );
  const facultyOfferingIds = mine
    .filter((a) => a.isFaculty)
    .map((a) => a.offeringId);
  const inchargeOfferingIds = mine
    .filter((a) => a.isSubjectIncharge)
    .map((a) => a.offeringId);

  const effectiveSet = new Set<RoleCode>(user.roles);
  if (facultyOfferingIds.length > 0 && !effectiveSet.has('FACULTY')) {
    effectiveSet.add('FACULTY');
  }
  if (inchargeOfferingIds.length > 0) {
    effectiveSet.add('SUBJECT_INCHARGE');
  }

  return {
    ...user,
    effectiveRoles: Array.from(effectiveSet),
    facultyOfferingIds,
    inchargeOfferingIds,
  };
}

export function hasPermission(
  user: AuthUser | null,
  permission: PermissionCode
): boolean {
  if (!user) return false;
  return user.permissions.includes(permission);
}

export const can = hasPermission;

export function hasAnyPermission(
  user: AuthUser | null,
  permissions: PermissionCode[]
): boolean {
  if (!user) return false;
  if (permissions.length === 0) return true;
  return permissions.some((perm) => user.permissions.includes(perm));
}

export function isCollegeWideScope(user: AuthUser | null): boolean {
  if (!user) return false;
  return user.roles.includes('SUPER_ADMIN');
}

function isScopeActive(scope: UserDataScope, referenceDate = new Date()): boolean {
  if (!scope.isActive) return false;
  const from = new Date(scope.validFrom);
  if (Number.isFinite(from.getTime()) && referenceDate < from) return false;
  if (scope.validTo) {
    const to = new Date(scope.validTo);
    if (Number.isFinite(to.getTime()) && referenceDate > to) return false;
  }
  return true;
}

/**
 * Deny-by-default scope filter for offerings.
 * Super Admin has college-wide scope.
 * College Admin sees ONLY offerings within their active assigned course scope (deny by default if empty).
 * Coordinators, Subject In-charges, and Faculty see ONLY offerings matching active scopes or active assignments.
 */
export function isOfferingInUserScope(
  user: AuthUser | null,
  offering: AcademicOffering
): boolean {
  if (!user) return false;
  if (isCollegeWideScope(user)) return true;

  if (user.roles.includes('COLLEGE_ADMIN')) {
    const activeCourseScopes = user.scopes.filter(
      (s) => s.scopeType === 'course' && isScopeActive(s)
    );
    if (activeCourseScopes.length === 0) return false;
    return activeCourseScopes.some((s) => s.scopeRecordId === offering.courseId);
  }

  if (
    user.facultyOfferingIds?.includes(offering.id) ||
    user.inchargeOfferingIds?.includes(offering.id)
  ) {
    return true;
  }

  const activeScopes = user.scopes.filter((s) => isScopeActive(s));
  if (activeScopes.length === 0) return false;

  return activeScopes.some((scope) => {
    switch (scope.scopeType) {
      case 'offering':
        return scope.scopeRecordId === offering.id;
      case 'course':
        return scope.scopeRecordId === offering.courseId;
      case 'semester':
        return scope.scopeRecordId === offering.semesterId;
      case 'division':
        return scope.scopeRecordId === offering.divisionId;
      case 'subject':
        return scope.scopeRecordId === offering.subjectId;
      case 'year':
        return scope.scopeRecordId === offering.academicYearId;
      default:
        return false;
    }
  });
}

export function filterOfferingsByUserScope(
  user: AuthUser | null,
  offerings: AcademicOffering[]
): AcademicOffering[] {
  return offerings.filter((off) => isOfferingInUserScope(user, off));
}
