import { getEffectiveRoles } from '@/src/lib/permissions';
import type { AuthUser, PermissionCode, RoleCode } from '@/src/types';

export type NavGroupKey =
  | ''
  | 'ADMINISTRATION'
  | 'ACADEMIC SETUP'
  | 'EXAMINATION'
  | 'ANALYSIS & REPORTS';

export type NavIconName =
  | 'dashboard'
  | 'masters'
  | 'users'
  | 'settings'
  | 'academic-year'
  | 'allocations'
  | 'students'
  | 'exams'
  | 'marks-entry'
  | 'review-queue'
  | 'results'
  | 'reports'
  | 'export'
  | 'audit';

export interface NavItemConfig {
  id: string;
  label: string;
  icon: NavIconName;
  path: string;
  permission: PermissionCode | null;
  group: NavGroupKey;
  enabled: boolean;
  hidden?: boolean;
  rail?: boolean;
  roles: RoleCode[];
  end?: boolean;
}

export const NAV_GROUP_ORDER: NavGroupKey[] = [
  '',
  'ADMINISTRATION',
  'ACADEMIC SETUP',
  'EXAMINATION',
  'ANALYSIS & REPORTS',
];

export const NAV_CONFIG: NavItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: 'dashboard',
    path: '/dashboard',
    permission: null,
    group: '',
    enabled: true,
    rail: true,
    roles: [
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
      'FACULTY',
    ],
    end: true,
  },
  {
    id: 'masters',
    label: 'Institution Masters',
    icon: 'masters',
    path: '/masters',
    permission: 'MASTERS_VIEW',
    group: 'ADMINISTRATION',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN'],
  },
  {
    id: 'users',
    label: 'Users & Faculty',
    icon: 'users',
    path: '/users',
    permission: 'USERS_VIEW',
    group: 'ADMINISTRATION',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN'],
  },
  {
    id: 'audit',
    label: 'Activity & Audit Log',
    icon: 'audit',
    path: '/audit',
    permission: 'AUDIT_VIEW',
    group: 'ADMINISTRATION',
    enabled: true,
    rail: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN'],
  },
  {
    id: 'communications-settings',
    label: 'Communication Settings',
    icon: 'settings',
    path: '/settings/communications',
    permission: 'COMMS_VIEW',
    group: 'ADMINISTRATION',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN'],
  },
  {
    id: 'academic-year',
    label: 'Academic Year & Offerings',
    icon: 'academic-year',
    path: '/academic-year',
    permission: 'ACADEMIC_YEAR_VIEW',
    group: 'ACADEMIC SETUP',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN', 'ACADEMIC_COORDINATOR'],
  },
  {
    id: 'allocations',
    label: 'Faculty Allocations',
    icon: 'allocations',
    path: '/allocations',
    permission: 'ALLOCATION_VIEW',
    group: 'ACADEMIC SETUP',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN', 'ACADEMIC_COORDINATOR'],
  },
  {
    id: 'students',
    label: 'Student Register',
    icon: 'students',
    path: '/students',
    permission: 'STUDENT_VIEW',
    group: 'ACADEMIC SETUP',
    enabled: true,
    rail: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN', 'ACADEMIC_COORDINATOR', 'FACULTY'],
  },
  {
    id: 'exams',
    label: 'Exam Setup',
    icon: 'exams',
    path: '/exams',
    permission: 'EXAM_VIEW',
    group: 'EXAMINATION',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN', 'ACADEMIC_COORDINATOR'],
  },
  {
    id: 'marks-entry',
    label: 'Marks Entry',
    icon: 'marks-entry',
    path: '/marks-entry',
    permission: 'MARKS_EDIT',
    group: 'EXAMINATION',
    enabled: true,
    rail: true,
    roles: ['SUPER_ADMIN', 'FACULTY', 'SUBJECT_INCHARGE'],
  },
  {
    id: 'marks-import',
    label: 'Import Mark Sheet',
    icon: 'marks-entry',
    path: '/marks-import',
    permission: 'MARKS_IMPORT',
    group: 'EXAMINATION',
    enabled: true,
    roles: ['SUPER_ADMIN', 'COLLEGE_ADMIN', 'SUBJECT_INCHARGE', 'FACULTY'],
  },
  {
    id: 'review-queue',
    label: 'Marks Review Queue',
    icon: 'review-queue',
    path: '/review-queue',
    permission: 'MARKS_APPROVE',
    group: 'EXAMINATION',
    enabled: true,
    rail: true,
    roles: [
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
    ],
  },
  {
    id: 'results',
    label: 'Result Analytics',
    icon: 'results',
    path: '/results',
    permission: 'RESULTS_VIEW',
    group: 'ANALYSIS & REPORTS',
    enabled: true,
    rail: true,
    roles: [
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
    ],
  },
  {
    id: 'reports',
    label: 'Student & Faculty Reports',
    icon: 'reports',
    path: '/reports',
    permission: 'REPORTS_VIEW',
    group: 'ANALYSIS & REPORTS',
    enabled: true,
    rail: true,
    roles: [
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
      'FACULTY',
    ],
  },
  {
    id: 'export',
    label: 'Export & Print',
    icon: 'export',
    path: '/export',
    permission: 'REPORT_EXPORT',
    group: 'ANALYSIS & REPORTS',
    enabled: true,
    roles: [
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
    ],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    icon: 'reports',
    path: '/notifications',
    permission: null,
    group: '',
    enabled: true,
    hidden: true,
    roles: [
      'SUPER_ADMIN',
      'COLLEGE_ADMIN',
      'ACADEMIC_COORDINATOR',
      'SUBJECT_INCHARGE',
      'FACULTY',
    ],
  },
];

export function isNavItemPermitted(
  user: AuthUser | null,
  item: NavItemConfig
): boolean {
  if (!user) return false;
  if (user.roles.includes('SUPER_ADMIN')) {
    return item.enabled;
  }

  const effectiveRoles = getEffectiveRoles(user);
  const hasRole = item.roles.some((role) => effectiveRoles.includes(role));
  if (!hasRole) return false;

  // Users with active Subject In-charge assignment see review-queue / results / export for their offerings
  const derivedIncharge =
    (user.inchargeOfferingIds?.length ?? 0) > 0 &&
    item.roles.includes('SUBJECT_INCHARGE') &&
    (item.id === 'review-queue' ||
      item.id === 'results' ||
      item.id === 'export');
  if (derivedIncharge) return true;

  if (!item.permission) return true;
  return user.permissions.includes(item.permission);
}

export function isNavItemVisible(
  user: AuthUser | null,
  item: NavItemConfig
): boolean {
  return item.enabled && !item.hidden && isNavItemPermitted(user, item);
}

export function getVisibleNavItems(user: AuthUser | null): NavItemConfig[] {
  return NAV_CONFIG.filter((item) => isNavItemVisible(user, item));
}

export function getRailShortcuts(user: AuthUser | null): NavItemConfig[] {
  return getVisibleNavItems(user)
    .filter((item) => item.rail)
    .slice(0, 5);
}

export function getNavItemByPath(pathname: string): NavItemConfig | undefined {
  return NAV_CONFIG.find((item) =>
    item.end
      ? pathname === item.path
      : pathname === item.path || pathname.startsWith(`${item.path}/`)
  );
}

export function canUserAccessRoute(
  user: AuthUser | null,
  pathname: string
): boolean {
  if (pathname === '/profile' || pathname === '/notifications') {
    return Boolean(user);
  }
  const matched = getNavItemByPath(pathname);
  if (!matched) return true;
  return matched.enabled && isNavItemPermitted(user, matched);
}

export function getPageTitleForPath(pathname: string): string {
  if (pathname === '/profile') return 'My Profile — KLE College, Belagavi';
  if (pathname === '/notifications') {
    return 'Notifications — KLE College, Belagavi';
  }
  if (pathname === '/403') return 'Access Restricted — KLE College, Belagavi';
  const matched = getNavItemByPath(pathname);
  if (matched && matched.enabled) {
    return `${matched.label} — KLE College, Belagavi`;
  }
  return 'KLE College, Belagavi — Result Analysis System';
}
