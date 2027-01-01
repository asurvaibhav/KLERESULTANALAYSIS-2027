import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  UserAvatar,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Drawer,
  ErrorState,
  Input,
  MultiSelect,
  Select,
  StatusChip,
  Stepper,
  Tabs,
  type DataTableColumn,
  type StepItem,
} from '@/src/components/ui';
import { NotFoundPage } from '@/src/features/errors/NotFoundPage';
import { normalizeIndianPhone } from '@/src/lib/academic';
import { formatDateTime } from '@/src/lib/format';
import {
  getCreatableRoles,
  hasPermission,
  ROLE_LABELS,
} from '@/src/lib/permissions';
import {
  api,
  communicationService,
  loginEventService,
  type ChannelDeliveryOutcome,
} from '@/src/services';
import { triggerFacultyInviteEmail } from '@/src/services/emailApiClient';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type {
  AccountStatus,
  AuthUser,
  RoleCode,
  UserDataScope,
} from '@/src/types';

type EffectiveAccountStatus = AccountStatus | 'expired';

const STATUS_LABELS: Record<EffectiveAccountStatus, string> = {
  invited: 'Invited',
  expired: 'Expired',
  active: 'Active',
  inactive: 'Inactive',
  locked: 'Locked',
};

function getEffectiveAccountStatus(u: AuthUser): EffectiveAccountStatus {
  if (
    u.accountStatus === 'invited' &&
    u.activationExpiresAt &&
    new Date(u.activationExpiresAt).getTime() <= Date.now()
  ) {
    return 'expired';
  }
  return u.accountStatus;
}

const USER_STEPS: StepItem[] = [
  { id: 'profile', title: 'Profile', description: 'Personal & contact details' },
  { id: 'roles', title: 'Roles & Scope', description: 'Access & validity' },
  { id: 'review', title: 'Review & Send', description: 'Delivery channels & confirm' },
];

const profileStepSchema = z.object({
  fullName: z.string().trim().min(3, 'Full name is required (min 3 characters).'),
  email: z.string().trim().email('Enter a valid institutional email address.'),
  phone: z
    .string()
    .trim()
    .min(1, 'Mobile number is required.')
    .refine(
      (v) => normalizeIndianPhone(v) !== null,
      'Enter a valid 10-digit Indian mobile number starting with 6–9.'
    ),
  employeeCode: z.string().trim().optional(),
  designation: z.string().trim().min(2, 'Designation is required.'),
  department: z.string().trim().min(2, 'Department is required.'),
});

interface UserDraftState {
  id?: number;
  initialRoles?: RoleCode[];
  initialCourseIds?: string[];
  fullName: string;
  email: string;
  phone: string;
  employeeCode: string;
  designation: string;
  department: string;
  roles: RoleCode[];
  courseIds: string[];
  validFrom: string;
  validTo: string;
  sendEmail: boolean;
}

const INITIAL_DRAFT: UserDraftState = {
  fullName: '',
  email: '',
  phone: '',
  employeeCode: '',
  designation: '',
  department: 'Computer Applications (BCA)',
  roles: [],
  courseIds: [],
  validFrom: '2026-06-01',
  validTo: '2027-05-31',
  sendEmail: true,
};

interface OnboardingResultState {
  user: AuthUser;
  mode: 'create' | 'resend';
  deliveries: ChannelDeliveryOutcome[];
  canRevealOnce: boolean;
  revealedCredentials: {
    temporaryPassword: string;
    username?: string;
  } | null;
  revealExhausted: boolean;
  expressInvitePassword?: string;
}

export const UsersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentUser = useAuthStore((s) => s.user);
  const setSessionUser = useAuthStore((s) => s.setSessionUser);
  const addToast = useUiStore((s) => s.addToast);

  const creatableRoles = useMemo(
    () => getCreatableRoles(currentUser?.roles ?? []),
    [currentUser?.roles]
  );

  const canCreateUsers =
    hasPermission(currentUser, 'USERS_CREATE') && creatableRoles.length > 0;
  const canResendCredentials = hasPermission(currentUser, 'CREDENTIALS_RESEND');
  const isSuperAdmin = Boolean(currentUser?.roles.includes('SUPER_ADMIN'));

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');

  // Add/Edit 3-step Drawer
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<UserDraftState>(INITIAL_DRAFT);
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [step2Error, setStep2Error] = useState('');

  // Result Panel Drawer (after Create or Resend)
  const [resultState, setResultState] = useState<OnboardingResultState | null>(
    null
  );
  const [copiedField, setCopiedField] = useState<'pwd' | 'user' | null>(null);
  const [showRevealedPassword, setShowRevealedPassword] = useState(true);
  const [retryingLogId, setRetryingLogId] = useState<number | null>(null);

  // View Profile Drawer & Tabs
  const [profileUser, setProfileUser] = useState<AuthUser | null>(null);
  const [profileTab, setProfileTab] = useState<'overview' | 'notifications' | 'signins'>('overview');

  // Confirm Dialog for Activate/Deactivate
  const [statusConfirm, setStatusConfirm] = useState<{
    user: AuthUser;
    nextStatus: 'active' | 'inactive';
  } | null>(null);
  const [courseChangeConfirmOpen, setCourseChangeConfirmOpen] = useState(false);

  const rawHighlightParam = searchParams.get('highlightUserId')?.trim() || null;

  const {
    data: users = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['users', currentUser?.id],
    queryFn: () => api.getUsers(currentUser),
  });

  const highlightedUser = useMemo(() => {
    if (!rawHighlightParam) return null;
    return (
      users.find(
        (u) =>
          (u.authId && u.authId === rawHighlightParam) ||
          (/^\d+$/.test(rawHighlightParam) && u.id === Number(rawHighlightParam))
      ) ?? null
    );
  }, [rawHighlightParam, users]);
  const highlightUserId = highlightedUser?.id ?? null;

  const invalidHighlightRequested =
    !isLoading &&
    Boolean(rawHighlightParam) &&
    !highlightedUser;

  // Auto-open highlighted user profile from notification deep links
  useEffect(() => {
    if (!highlightedUser) return;
    setProfileUser(highlightedUser);
    setProfileTab('overview');
  }, [highlightedUser]);

  const { data: masters } = useQuery({
    queryKey: ['masters', currentUser?.id],
    queryFn: () => api.getMasters(currentUser),
  });

  const { data: notificationLogs = [] } = useQuery({
    queryKey: ['notification-logs', currentUser?.id],
    queryFn: () => api.getNotificationLogs(currentUser),
  });

  const {
    data: profileLoginEvents = [],
    isLoading: profileSigninsLoading,
  } = useQuery({
    queryKey: ['user-login-events', profileUser?.id],
    queryFn: () =>
      profileUser
        ? loginEventService.listForUser(profileUser.id, currentUser)
        : Promise.resolve([]),
    enabled: Boolean(profileUser),
  });

  const invalidateUserQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['users'] });
    queryClient.invalidateQueries({ queryKey: ['notification-logs'] });
    queryClient.invalidateQueries({ queryKey: ['audit'] });
    queryClient.invalidateQueries({ queryKey: ['login-events'] });
    queryClient.invalidateQueries({ queryKey: ['user-login-events'] });
  };

  const assignableRoleOptions = useMemo(() => {
    if (draft.id && isSuperAdmin) {
      return (
        [
          'SUPER_ADMIN',
          'COLLEGE_ADMIN',
          'ACADEMIC_COORDINATOR',
          'SUBJECT_INCHARGE',
          'FACULTY',
        ] as RoleCode[]
      ).map((r) => ({ value: r, label: ROLE_LABELS[r] }));
    }
    return creatableRoles.map((r) => ({ value: r, label: ROLE_LABELS[r] }));
  }, [creatableRoles, draft.id, isSuperAdmin]);

  const roleFilterOptions = useMemo(() => {
    const roles: RoleCode[] = isSuperAdmin
      ? [
          'SUPER_ADMIN',
          'COLLEGE_ADMIN',
          'ACADEMIC_COORDINATOR',
          'SUBJECT_INCHARGE',
          'FACULTY',
        ]
      : ['ACADEMIC_COORDINATOR', 'SUBJECT_INCHARGE', 'FACULTY'];
    return roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }));
  }, [isSuperAdmin]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && !u.roles.includes(roleFilter as RoleCode)) return false;
      if (statusFilter && getEffectiveAccountStatus(u) !== statusFilter) return false;
      if (q) {
        const hit =
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.phone ?? '').toLowerCase().includes(q) ||
          u.employeeCode.toLowerCase().includes(q) ||
          u.department.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  // Dynamic cascading scope options for Step 2
  const activeCourses = useMemo(
    () =>
      scopeService.filterByCourse(
        currentUser,
        (masters?.courses ?? []).filter((c) => c.isActive),
        (c) => c.id
      ),
    [currentUser, masters?.courses]
  );

  const activeAdminsByCourse = useMemo(() => {
    const map = new Map<number, number>();
    for (const u of users) {
      if (u.roles.includes('COLLEGE_ADMIN') && u.accountStatus !== 'inactive') {
        for (const sc of u.scopes) {
          if (sc.scopeType === 'course' && sc.isActive) {
            map.set(sc.scopeRecordId, (map.get(sc.scopeRecordId) ?? 0) + 1);
          }
        }
      }
    }
    return map;
  }, [users]);

  const programmeLevelMap = useMemo(
    () => new Map((masters?.programmeLevels ?? []).map((l) => [l.id, l])),
    [masters?.programmeLevels]
  );

  const groupedActiveCourses = useMemo(() => {
    const ug: typeof activeCourses = [];
    const pg: typeof activeCourses = [];
    const other: typeof activeCourses = [];
    for (const c of activeCourses) {
      const level = programmeLevelMap.get(c.programmeLevelId);
      const code = level?.levelCode?.toUpperCase();
      if (code === 'UG') ug.push(c);
      else if (code === 'PG') pg.push(c);
      else other.push(c);
    }
    return [
      { key: 'UG', label: 'Undergraduate (UG)', courses: ug },
      { key: 'PG', label: 'Postgraduate (PG)', courses: pg },
      ...(other.length > 0 ? [{ key: 'OTHER', label: 'Other Programmes', courses: other }] : []),
    ].filter((g) => g.courses.length > 0);
  }, [activeCourses, programmeLevelMap]);

  const courseMap = useMemo(
    () => new Map((masters?.courses ?? []).map((c) => [c.id, c])),
    [masters?.courses]
  );
  const semesterMap = useMemo(
    () => new Map((masters?.semesters ?? []).map((s) => [s.id, s])),
    [masters?.semesters]
  );
  const divisionMap = useMemo(
    () => new Map((masters?.divisions ?? []).map((d) => [d.id, d])),
    [masters?.divisions]
  );
  const subjectMap = useMemo(
    () => new Map((masters?.subjects ?? []).map((s) => [s.id, s])),
    [masters?.subjects]
  );

  const isSuperAdminDraft = draft.roles.includes('SUPER_ADMIN');
  const isCollegeAdminDraft =
    !isSuperAdminDraft && draft.roles.includes('COLLEGE_ADMIN');

  const actorLockedCourseIds = useMemo(() => {
    if (isSuperAdmin) return null;
    const allowed = scopeService.getAllowedCourseIds(currentUser);
    if (!Array.isArray(allowed) || allowed.length === 0) return null;
    return allowed.map(String);
  }, [isSuperAdmin, currentUser]);

  const buildScopesFromDraft = (): Omit<UserDataScope, 'id' | 'userId'>[] => {
    if (isSuperAdminDraft) return [];

    const validTo = draft.validTo.trim() || null;

    if (isCollegeAdminDraft) {
      const cid = Number(draft.courseIds[0]);
      const c = courseMap.get(cid);
      if (!c) return [];
      return [
        {
          scopeType: 'course',
          scopeRecordId: cid,
          scopeLabel: `${c.courseCode} (${c.courseName})`,
          accessLevel: 'WRITE',
          validFrom: draft.validFrom || '2026-06-01',
          validTo,
          isActive: true,
        },
      ];
    }

    const scopes: Omit<UserDataScope, 'id' | 'userId'>[] = [];
    for (const cid of draft.courseIds) {
      const id = Number(cid);
      const c = courseMap.get(id);
      if (!c) continue;
      scopes.push({
        scopeType: 'course',
        scopeRecordId: id,
        scopeLabel: `${c.courseCode} (${c.courseName})`,
        accessLevel: 'WRITE',
        validFrom: draft.validFrom,
        validTo,
        isActive: true,
      });
    }
    return scopes;
  };

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(currentUser, masters?.courses),
    [currentUser, masters?.courses]
  );

  const openCreateDrawer = () => {
    const defaultRole: RoleCode = isSuperAdmin ? 'COLLEGE_ADMIN' : 'FACULTY';
    const allowed = scopeService.getAllowedCourseIds(currentUser);
    const defaultCourseIds =
      !isSuperAdmin && Array.isArray(allowed) && allowed.length === 1
        ? [String(allowed[0])]
        : [];
    const defaultDept = scopeSummary.courseName
      ? `${scopeSummary.courseName} (${scopeSummary.courseCode})`
      : '';
    setDraft({
      ...INITIAL_DRAFT,
      department: defaultDept,
      initialRoles: [],
      initialCourseIds: [],
      roles: creatableRoles.includes(defaultRole)
        ? [defaultRole]
        : creatableRoles.slice(0, 1),
      courseIds: defaultCourseIds,
    });
    setProfileErrors({});
    setStep2Error('');
    setStep(0);
    setWizardOpen(true);
  };

  const openEditDrawer = (u: AuthUser) => {
    const activeScopes = u.scopes.filter((s) => s.isActive);
    const existingCourseIds = activeScopes
      .filter((s) => s.scopeType === 'course')
      .map((s) => String(s.scopeRecordId));
    setDraft({
      id: u.id,
      initialRoles: [...u.roles],
      initialCourseIds: existingCourseIds,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone ?? '',
      employeeCode: u.employeeCode,
      designation: u.designation,
      department: u.department,
      roles: [...u.roles],
      courseIds: existingCourseIds,
      validFrom: activeScopes[0]?.validFrom ?? '2026-06-01',
      validTo: activeScopes[0]?.validTo ?? '2027-05-31',
      sendEmail: true,
    });
    setProfileErrors({});
    setStep2Error('');
    setStep(0);
    setWizardOpen(true);
  };

  const handleNextStep = () => {
    if (step === 0) {
      const res = profileStepSchema.safeParse({
        fullName: draft.fullName,
        email: draft.email,
        phone: draft.phone,
        employeeCode: draft.employeeCode,
        designation: draft.designation,
        department: draft.department,
      });
      if (!res.success) {
        const nextErrs: Record<string, string> = {};
        for (const issue of res.error.issues) {
          const key = String(issue.path[0] ?? '');
          if (key && !nextErrs[key]) nextErrs[key] = issue.message;
        }
        setProfileErrors(nextErrs);
        return;
      }
      setProfileErrors({});
      setStep(1);
      return;
    }

    if (step === 1) {
      if (draft.roles.length === 0) {
        setStep2Error('Select at least one role for this account.');
        return;
      }
      if (isCollegeAdminDraft) {
        if (draft.courseIds.length !== 1) {
          setStep2Error('Select exactly one course for this College Admin.');
          return;
        }
      } else if (!isSuperAdminDraft) {
        if (draft.courseIds.length === 0) {
          setStep2Error(
            activeCourses.length === 0
              ? 'No courses found. Add courses in Institution Masters.'
              : 'Select at least one course for this account.'
          );
          return;
        }
        if (!draft.validFrom) {
          setStep2Error('Select a scope Valid From date.');
          return;
        }
        if (draft.validTo && draft.validTo < draft.validFrom) {
          setStep2Error('Valid To date must be on or after Valid From date.');
          return;
        }
      }
      setStep2Error('');
      setStep(2);
    }
  };

  const normalizedDraftPhone = normalizeIndianPhone(draft.phone) ?? '';

  const saveUserMutation = useMutation({
    mutationFn: async () => {
      const scopes = buildScopesFromDraft();
      const username = draft.email.trim().toLowerCase().split('@')[0];
      const phoneValue = normalizedDraftPhone || draft.phone.trim();
      return api.saveUser({
        id: draft.id,
        fullName: draft.fullName,
        email: draft.email,
        phone: phoneValue,
        username,
        designation: draft.designation,
        department: draft.department,
        employeeCode: draft.employeeCode.trim(),
        roles: !draft.id && isSuperAdmin ? ['COLLEGE_ADMIN'] : draft.roles,
        scopes,
        sendEmail: draft.sendEmail,
        actor: currentUser,
      });
    },
    onSuccess: (res) => {
      invalidateUserQueries();
      if (currentUser && res.user.id === currentUser.id) {
        setSessionUser(res.user);
      }
      setWizardOpen(false);
      if (res.deliveries && res.deliveries.length > 0) {
        setResultState({
          user: res.user,
          mode: 'create',
          deliveries: res.deliveries,
          canRevealOnce: Boolean(res.canRevealOnce),
          revealedCredentials: null,
          revealExhausted: false,
          expressInvitePassword: res.expressInvitePassword,
        });
        const anyFailed = res.deliveries.some((d) => d.status === 'FAILED');
        addToast({
          title: anyFailed
            ? `Account created with delivery issue for ${res.user.fullName}`
            : `Onboarding credentials dispatched to ${res.user.fullName}`,
          variant: anyFailed ? 'warning' : 'success',
        });
      } else {
        addToast({
          title: `Updated ${res.user.fullName}`,
          description: 'Profile, roles, and scope assignments saved.',
          variant: 'success',
        });
      }
    },
    onError: (err) => {
      addToast({
        title: 'Unable to save user',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const resendCredentialsMutation = useMutation({
    mutationFn: (targetUser: AuthUser) =>
      api.resendCredentials(
        targetUser.id,
        {
          sendEmail: true,
        },
        currentUser
      ),
    onSuccess: (res, targetUser) => {
      invalidateUserQueries();
      setResultState({
        user: targetUser,
        mode: 'resend',
        deliveries: res.deliveries,
        canRevealOnce: res.canRevealOnce,
        revealedCredentials: null,
        revealExhausted: false,
      });
      const anyFailed = res.deliveries.some((d) => d.status === 'FAILED');
      addToast({
        title: anyFailed
          ? 'New credentials generated with delivery warning'
          : 'New onboarding credentials sent',
        description: res.message,
        variant: anyFailed ? 'warning' : 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Failed to resend credentials',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const revealCredentialsMutation = useMutation({
    mutationFn: (userId: number) =>
      api.revealUserCredentials(userId, currentUser),
    onSuccess: (creds) => {
      invalidateUserQueries();
      setResultState((prev) =>
        prev
          ? {
              ...prev,
              canRevealOnce: false,
              revealedCredentials: creds,
              revealExhausted: true,
            }
          : prev
      );
      addToast({
        title: 'One-time credentials revealed',
        description: 'Copy them now; this view cannot be opened again.',
        variant: 'info',
      });
    },
    onError: (err) => {
      setResultState((prev) =>
        prev ? { ...prev, canRevealOnce: false, revealExhausted: true } : prev
      );
      addToast({
        title: 'Credentials unavailable',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const handleRetryChannel = async (delivery: ChannelDeliveryOutcome) => {
    if (!currentUser) return;
    setRetryingLogId(delivery.logId);
    try {
      if (delivery.retrySource === 'express') {
        const targetAuthId = resultState?.user.authId;
        const tempPwd = resultState?.expressInvitePassword;
        if (!targetAuthId || !tempPwd) {
          addToast({
            title: 'Retry unavailable',
            description: 'Use Resend credentials to generate a new temporary password and retry email delivery.',
            variant: 'warning',
          });
          return;
        }
        const emailRes = await triggerFacultyInviteEmail({
          userId: targetAuthId,
          temporaryPassword: tempPwd,
        });
        setResultState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            deliveries: prev.deliveries.map((d) =>
              d.retrySource === 'express' && d.logId === delivery.logId
                ? {
                    ...d,
                    status: emailRes.sent ? 'SENT' : 'FAILED',
                    attempts: d.attempts + 1,
                    error: emailRes.sent ? null : emailRes.message,
                  }
                : d
            ),
          };
        });
        addToast({
          title: emailRes.sent
            ? 'EMAIL delivery succeeded'
            : 'EMAIL retry failed',
          description: emailRes.sent ? undefined : emailRes.message,
          variant: emailRes.sent ? 'success' : 'error',
        });
        return;
      }

      const updated = await communicationService.retryLog(
        delivery.logId,
        currentUser
      );
      invalidateUserQueries();
      setResultState((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          deliveries: prev.deliveries.map((d) =>
            d.logId === delivery.logId
              ? {
                  ...d,
                  status:
                    updated.deliveryStatus === 'SENT'
                      ? 'SENT'
                      : updated.deliveryStatus === 'FAILED'
                      ? 'FAILED'
                      : 'QUEUED',
                  attempts: updated.attempts ?? d.attempts + 1,
                  error: updated.failureReason ?? null,
                }
              : d
          ),
        };
      });
      addToast({
        title:
          updated.deliveryStatus === 'SENT'
            ? `${delivery.channel} delivery succeeded`
            : `${delivery.channel} retry failed`,
        description: updated.failureReason ?? undefined,
        variant: updated.deliveryStatus === 'SENT' ? 'success' : 'error',
      });
    } catch (err) {
      addToast({
        title: 'Retry failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setRetryingLogId(null);
    }
  };

  const toggleStatusMutation = useMutation({
    mutationFn: ({
      userId,
      nextStatus,
    }: {
      userId: number;
      nextStatus: 'active' | 'inactive';
    }) => api.toggleUserStatus(userId, nextStatus, currentUser),
    onSuccess: (updated) => {
      invalidateUserQueries();
      setStatusConfirm(null);
      if (profileUser?.id === updated.id) {
        setProfileUser(updated);
      }
      addToast({
        title:
          updated.accountStatus === 'active'
            ? `${updated.fullName} activated`
            : `${updated.fullName} deactivated`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Status change failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const unlockMutation = useMutation({
    mutationFn: (userId: number) => api.unlockUser(userId, currentUser),
    onSuccess: (updated) => {
      invalidateUserQueries();
      if (profileUser?.id === updated.id) {
        setProfileUser(updated);
      }
      addToast({
        title: `Account unlocked for ${updated.fullName}`,
        description: 'Failed login counter reset.',
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not unlock account',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const handleCopyText = async (text: string, field: 'pwd' | 'user') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      addToast({
        title: 'Clipboard unavailable',
        description: 'Copy the text manually from the panel.',
        variant: 'warning',
      });
    }
  };

  const profileNotifications = useMemo(() => {
    if (!profileUser) return [];
    return notificationLogs.filter((n) => n.userId === profileUser.id);
  }, [profileUser, notificationLogs]);

  const columns: DataTableColumn<AuthUser>[] = [
    {
      key: 'user',
      header: 'User',
      sortable: true,
      sortValue: (u) => u.fullName,
      render: (u) => (
        <div
          className={`flex items-center gap-3 min-w-[200px] ${
            highlightUserId === u.id ? 'bg-[#FFF7EA] -m-1.5 p-1.5 rounded-[10px]' : ''
          }`}
        >
          <UserAvatar userId={u.id} name={u.fullName} size="sm" />
          <div className="min-w-0">
            <p className="font-bold text-ink-900 truncate">{u.fullName}</p>
            <p className="text-[12px] text-ink-500 truncate">
              {u.employeeCode || '—'} · {u.designation}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Email & Mobile',
      sortable: true,
      sortValue: (u) => u.email,
      render: (u) => (
        <div className="min-w-[180px]">
          <p className="text-[13px] text-ink-900 truncate">{u.email}</p>
          <p className="text-[12px] text-ink-500 tabular-nums">
            {u.phone || 'No mobile'}
          </p>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      render: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.roles.map((r) => (
            <Badge
              key={r}
              variant={
                r === 'COLLEGE_ADMIN' || r === 'SUPER_ADMIN'
                  ? 'primary'
                  : 'outline'
              }
            >
              {ROLE_LABELS[r]}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (u) => getEffectiveAccountStatus(u),
      render: (u) => {
        const eff = getEffectiveAccountStatus(u);
        return <StatusChip label={STATUS_LABELS[eff]} status={eff} />;
      },
    },
    {
      key: 'lastLogin',
      header: 'Last Login',
      sortable: true,
      sortValue: (u) => u.lastLoginAt ?? '',
      render: (u) => (
        <span className="text-[13px] text-ink-500 tabular-nums">
          {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never signed in'}
        </span>
      ),
    },
  ];

  if (invalidHighlightRequested) {
    return <NotFoundPage />;
  }

  if (isError) {
    return (
      <ErrorState
        title="Unable to load Users & Faculty"
        message={error instanceof Error ? error.message : 'Please try again.'}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & Faculty"
        subtitle={
          isSuperAdmin
            ? 'Create College Admin accounts (one course each), manage all institutional accounts, track credential delivery, and audit sign-in security.'
            : 'Onboard faculty and academic staff via email credentials and mobile OTP activation, assign scoped responsibilities, and manage account status.'
        }
        breadcrumbs={[{ label: 'Administration' }, { label: 'Users & Faculty' }]}
        actions={
          canCreateUsers ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={openCreateDrawer}
            >
              {isSuperAdmin ? 'Add College Admin' : 'Add user'}
            </Button>
          ) : undefined
        }
      />

      <DataTable
        data={filteredUsers}
        columns={columns}
        rowKey={(u) => u.id}
        loading={isLoading}
        emptyTitle="No matching accounts"
        emptyDescription={
          isSuperAdmin
            ? 'Try clearing search filters or add a College Admin account.'
            : 'Try clearing search filters or add a new institutional user.'
        }
        emptyActionLabel={
          canCreateUsers
            ? isSuperAdmin
              ? 'Add College Admin'
              : 'Add user'
            : undefined
        }
        onEmptyAction={canCreateUsers ? openCreateDrawer : undefined}
        toolbar={
          <div className="flex flex-wrap items-center gap-2.5 w-full">
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, mobile..."
                className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>

            <div className="w-48">
              <Select
                placeholder="All roles"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                options={roleFilterOptions}
              />
            </div>

            <div className="w-40">
              <Select
                placeholder="All statuses"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'invited', label: 'Invited' },
                  { value: 'expired', label: 'Expired' },
                  { value: 'active', label: 'Active' },
                  { value: 'inactive', label: 'Inactive' },
                  { value: 'locked', label: 'Locked' },
                ]}
              />
            </div>
          </div>
        }
        rowActions={(u) => {
          const isSelf = currentUser?.id === u.id;
          const isCrossCourse =
            !isSuperAdmin && scopeService.isCrossCourseUser(u);
          const canEditThis =
            isSuperAdmin ||
            (!u.roles.includes('SUPER_ADMIN') &&
              !u.roles.includes('COLLEGE_ADMIN') &&
              !isCrossCourse);
          return (
            <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={() => {
                  setProfileTab('overview');
                  setProfileUser(u);
                }}
              >
                Profile
              </Button>
              {isCrossCourse && (
                <span className="text-[11px] text-ink-500 px-1.5">
                  Also assigned to another course. Only the Super Admin can change this user.
                </span>
              )}
              {canEditThis && (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => openEditDrawer(u)}
                >
                  Edit
                </Button>
              )}
              {canResendCredentials &&
                canEditThis &&
                !isSelf &&
                u.accountStatus !== 'inactive' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Mail className="h-3.5 w-3.5" />}
                    loading={
                      resendCredentialsMutation.isPending &&
                      resendCredentialsMutation.variables?.id === u.id
                    }
                    onClick={() => resendCredentialsMutation.mutate(u)}
                  >
                    Resend credentials
                  </Button>
                )}
              {u.accountStatus === 'locked' && canEditThis && (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                  loading={
                    unlockMutation.isPending &&
                    unlockMutation.variables === u.id
                  }
                  onClick={() => unlockMutation.mutate(u.id)}
                >
                  Unlock account
                </Button>
              )}
              {!isSelf && canEditThis && u.accountStatus !== 'locked' && (
                <Button
                  size="sm"
                  variant={u.accountStatus === 'inactive' ? 'secondary' : 'ghost'}
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                  onClick={() =>
                    setStatusConfirm({
                      user: u,
                      nextStatus:
                        u.accountStatus === 'inactive' ? 'active' : 'inactive',
                    })
                  }
                >
                  {u.accountStatus === 'inactive' ? 'Activate' : 'Deactivate'}
                </Button>
              )}
            </div>
          );
        }}
      />

      {/* 3-Step Add / Edit User Drawer */}
      <Drawer
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title={
          draft.id
            ? `Edit ${draft.fullName}`
            : isSuperAdmin
            ? 'Add College Admin'
            : 'Add Institutional User'
        }
        subtitle={
          draft.id
            ? 'Update profile information, roles, and scoped responsibilities.'
            : isSuperAdmin
            ? 'Assign exactly one course to this College Admin and configure credential delivery.'
            : 'Complete profile, role access, and credential delivery channels.'
        }
        width="lg"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="secondary"
              onClick={() => {
                if (step === 0) setWizardOpen(false);
                else setStep((s) => s - 1);
              }}
            >
              {step === 0 ? 'Cancel' : 'Back'}
            </Button>
            {step < 2 ? (
              <Button onClick={handleNextStep}>Continue</Button>
            ) : (
              <Button
                loading={saveUserMutation.isPending}
                onClick={() => {
                  const isAdminCourseChange = Boolean(
                    draft.id &&
                      draft.initialRoles?.includes('COLLEGE_ADMIN') &&
                      isCollegeAdminDraft &&
                      draft.courseIds[0] !== draft.initialCourseIds?.[0]
                  );
                  if (isAdminCourseChange) {
                    setCourseChangeConfirmOpen(true);
                  } else {
                    saveUserMutation.mutate();
                  }
                }}
              >
                {draft.id ? 'Save changes' : 'Create user & dispatch'}
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-6">
          <Stepper steps={USER_STEPS} currentStep={step} />

          {step === 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Full Name"
                required
                placeholder="e.g. Prof. Pradeep Joshi"
                value={draft.fullName}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, fullName: e.target.value }))
                }
                error={profileErrors.fullName}
              />
              <Input
                label="Institutional Email"
                type="email"
                required
                placeholder="pradeep.j@kle.edu"
                value={draft.email}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, email: e.target.value }))
                }
                error={profileErrors.email}
              />
              <Input
                label="Mobile Number (+91)"
                required
                leftIcon={<Phone className="h-4 w-4" />}
                placeholder="+919845012345"
                helperText="Stored as +91XXXXXXXXXX"
                value={draft.phone}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, phone: e.target.value }))
                }
                error={profileErrors.phone}
              />
              <Input
                label="Employee Code (optional)"
                placeholder="e.g. KLE-FAC-048"
                value={draft.employeeCode}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, employeeCode: e.target.value }))
                }
                error={profileErrors.employeeCode}
              />
              <Input
                label="Designation"
                required
                placeholder="e.g. Assistant Professor"
                value={draft.designation}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, designation: e.target.value }))
                }
                error={profileErrors.designation}
              />
              <Input
                label="Department"
                required
                placeholder="e.g. Computer Applications (BCA)"
                value={draft.department}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, department: e.target.value }))
                }
                error={profileErrors.department}
              />
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              {step2Error && (
                <div
                  role="alert"
                  className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] font-bold text-danger"
                >
                  {step2Error}
                </div>
              )}

              {!draft.id && isSuperAdmin ? (
                <div className="p-3.5 rounded-[12px] bg-[#FFF7EA] border border-[#F5D692] space-y-1">
                  <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                    Assigned Role (Fixed)
                  </p>
                  <p className="text-[14px] font-bold text-ink-900">College Admin</p>
                  <p className="text-[12px] text-ink-600">
                    Super Admins create College Admin accounts only (one course each). Coordinators, Subject In-charges, and Faculty are created by their College Admin.
                  </p>
                </div>
              ) : (
                <MultiSelect
                  label="Assigned Roles *"
                  placeholder="Select role(s)"
                  options={assignableRoleOptions}
                  value={draft.roles}
                  onChange={(vals) => {
                    const nextRoles = vals as RoleCode[];
                    setStep2Error('');
                    setDraft((d) => ({
                      ...d,
                      roles: nextRoles,
                      courseIds: nextRoles.includes('SUPER_ADMIN')
                        ? []
                        : nextRoles.includes('COLLEGE_ADMIN')
                        ? d.courseIds.slice(0, 1)
                        : d.courseIds,
                    }));
                  }}
                />
              )}

              {isSuperAdminDraft ? (
                <div className="p-3.5 rounded-[12px] bg-[#FFF7EA] border border-[#F5D692] text-[13px] text-ink-800">
                  <strong>Institution-wide administrative access:</strong> Super Admin automatically covers all courses, semesters, and academic years.
                </div>
              ) : isCollegeAdminDraft ? (
                <div className="space-y-4 pt-2 border-t border-[#ECECEC]">
                  <div>
                    <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                      Course (Required)
                    </p>
                    <p className="text-[12px] text-ink-500 mt-0.5">
                      Select exactly one course. This College Admin will only manage data, users, exams, and analytics for that course.
                    </p>
                  </div>
                  {activeCourses.length === 0 ? (
                    <div className="p-4 rounded-[12px] border border-amber-300 bg-amber-50 text-[13px] text-amber-950 space-y-2">
                      <p className="font-semibold">
                        No courses found. Add courses in Institution Masters.
                      </p>
                      <Link to="/masters?tab=courses">
                        <Button type="button" size="sm" variant="secondary">
                          Open Institution Masters
                        </Button>
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {groupedActiveCourses.map((group) => (
                        <div key={group.key} className="space-y-2">
                          <p className="text-[12px] font-bold text-ink-700">
                            {group.label}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {group.courses.map((c) => {
                              const selected = draft.courseIds[0] === String(c.id);
                              const adminCount = activeAdminsByCourse.get(c.id) ?? 0;
                              return (
                                <label
                                  key={c.id}
                                  className={`flex items-start gap-3 p-3.5 rounded-[12px] border cursor-pointer transition-colors ${
                                    selected
                                      ? 'border-primary-500 bg-[#FFF7EA]'
                                      : 'border-[#ECECEC] bg-white hover:bg-[#FAFAFA]'
                                  }`}
                                >
                                  <input
                                    type="radio"
                                    name="collegeAdminCourse"
                                    value={String(c.id)}
                                    checked={selected}
                                    onChange={() => {
                                      setStep2Error('');
                                      setDraft((d) => ({
                                        ...d,
                                        courseIds: [String(c.id)],
                                      }));
                                    }}
                                    className="mt-1 h-4 w-4 accent-primary-600 cursor-pointer"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-[14px] font-bold text-ink-900">
                                      {c.courseCode} — {c.courseName}
                                    </p>
                                    <p className="text-[12px] text-ink-500 mt-0.5">
                                      {adminCount === 0
                                        ? 'No active College Admin assigned'
                                        : `${adminCount} active College ${adminCount === 1 ? 'Admin' : 'Admins'}`}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4 pt-2 border-t border-[#ECECEC]">
                  <div>
                    <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                      Course Scope
                    </p>
                    <p className="text-[12px] text-ink-500 mt-0.5">
                      Subjects and divisions are assigned later in Faculty Allocations.
                    </p>
                  </div>

                  {activeCourses.length === 0 ? (
                    <div className="p-4 rounded-[12px] border border-amber-300 bg-amber-50 text-[13px] text-amber-950 space-y-2">
                      <p className="font-semibold">
                        No courses found. Add courses in Institution Masters.
                      </p>
                      <Link to="/masters?tab=courses">
                        <Button type="button" size="sm" variant="secondary">
                          Open Institution Masters
                        </Button>
                      </Link>
                    </div>
                  ) : actorLockedCourseIds && actorLockedCourseIds.length === 1 ? (
                    <div className="space-y-1.5">
                      <p className="text-[13px] font-bold text-ink-900">
                        Course <span className="text-danger">*</span>
                      </p>
                      <div className="px-3.5 py-2.5 rounded-[12px] border border-[#ECECEC] bg-[#FAFAFA] text-[13px] font-semibold text-ink-900">
                        {(() => {
                          const locked = courseMap.get(Number(actorLockedCourseIds[0]));
                          return locked
                            ? `${locked.courseCode} — ${locked.courseName}`
                            : `Course ${actorLockedCourseIds[0]}`;
                        })()}
                      </div>
                      <p className="text-[12px] text-ink-500">
                        Locked to your assigned College Admin course.
                      </p>
                    </div>
                  ) : (
                    <MultiSelect
                      label="Course *"
                      placeholder="Select one or more courses"
                      options={activeCourses.map((c) => ({
                        value: String(c.id),
                        label: `${c.courseCode} — ${c.courseName}`,
                      }))}
                      value={draft.courseIds}
                      onChange={(vals) => {
                        setStep2Error('');
                        setDraft((d) => ({ ...d, courseIds: vals }));
                      }}
                    />
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <DatePicker
                      label="Scope Valid From"
                      required
                      value={draft.validFrom}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, validFrom: e.target.value }))
                      }
                    />
                    <DatePicker
                      label="Scope Valid To"
                      value={draft.validTo}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, validTo: e.target.value }))
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="p-4 rounded-[14px] bg-[#FAFAFA] border border-[#ECECEC] space-y-3">
                <div className="flex items-center gap-3">
                  <UserAvatar
                    userId={draft.id}
                    name={draft.fullName || 'User'}
                    size="md"
                    showPhoto={Boolean(draft.id)}
                  />
                  <div>
                    <p className="text-[15px] font-bold text-ink-900">
                      {draft.fullName}
                    </p>
                    <p className="text-[13px] text-ink-500">
                      {draft.designation} · {draft.department}
                    </p>
                  </div>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#ECECEC] text-[13px]">
                  <div>
                    <dt className="text-ink-500">Email</dt>
                    <dd className="font-bold text-ink-900">{draft.email}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Mobile</dt>
                    <dd className="font-bold text-ink-900 tabular-nums">
                      {normalizedDraftPhone || draft.phone}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Employee Code</dt>
                    <dd className="font-bold text-ink-900">
                      {draft.employeeCode.trim() || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Scope Validity</dt>
                    <dd className="text-ink-900">
                      {isSuperAdminDraft
                        ? 'Institution-wide'
                        : isCollegeAdminDraft
                        ? 'Single-course administrative scope'
                        : `${draft.validFrom} to ${draft.validTo || 'Open'}`}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="space-y-2">
                <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                  Roles & Scopes Summary
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {draft.roles.map((r) => (
                    <Badge key={r} variant="primary">
                      {ROLE_LABELS[r]}
                    </Badge>
                  ))}
                </div>
                {buildScopesFromDraft().length > 0 ? (
                  <ul className="space-y-1.5 pt-2">
                    {buildScopesFromDraft().map((sc, idx) => (
                      <li
                        key={`${sc.scopeType}-${sc.scopeRecordId}-${idx}`}
                        className="flex items-center justify-between px-3 py-2 rounded-[10px] bg-white border border-[#ECECEC] text-[13px]"
                      >
                        <span className="font-bold text-ink-900">
                          {sc.scopeLabel}
                        </span>
                        <Badge variant="outline">
                          {sc.scopeType.toUpperCase()}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[13px] text-ink-500 pt-1">
                    {isSuperAdminDraft
                      ? 'Institution-wide access applies automatically.'
                      : isCollegeAdminDraft
                      ? 'Select one course in Step 2.'
                      : 'No specific scope items selected yet — you can assign subject offerings later under Faculty Allocations.'}
                  </p>
                )}
              </div>

              {!draft.id && (
                <div className="p-4 rounded-[14px] border border-[#ECECEC] bg-white space-y-3">
                  <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                    Onboarding Credential Delivery
                  </p>
                  <div className="space-y-2.5">
                    <Checkbox
                      label={`Send onboarding email (${draft.email})`}
                      checked={draft.sendEmail}
                      onChange={(val) =>
                        setDraft((d) => ({ ...d, sendEmail: val }))
                      }
                    />
                  </div>
                  <div className="text-[12px] text-ink-600 bg-[#FAFAFA] rounded-[10px] p-3 space-y-1">
                    <p>
                      <strong>Email includes:</strong> Username, temporary password, activation link (/activate), and 72-hour validity.
                    </p>
                    <p>
                      <strong>Mobile verification:</strong> No SMS is sent at account creation. The user verifies their registered mobile number ({normalizedDraftPhone || 'valid +91 mobile'}) via a 6-digit SMS OTP on /activate.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </Drawer>

      {/* Result Drawer (Delivery Status & One-Time Credentials) */}
      <Drawer
        open={Boolean(resultState)}
        onClose={() => {
          setResultState(null);
          setCopiedField(null);
        }}
        title={
          resultState?.mode === 'resend'
            ? `Credentials Re-issued for ${resultState.user.fullName}`
            : `Account Created for ${resultState?.user.fullName ?? ''}`
        }
        subtitle="Review channel delivery status and copy credentials once if manual handover is needed."
        width="md"
        footer={
          <div className="flex items-center justify-end w-full">
            <Button
              onClick={() => {
                setResultState(null);
                setCopiedField(null);
              }}
            >
              Done
            </Button>
          </div>
        }
      >
        {resultState && (
          <div className="space-y-5">
            <div className="space-y-2.5">
              <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                Channel Delivery Status
              </h3>
              {resultState.deliveries.map((d) => (
                <div
                  key={`${d.channel}-${d.logId}`}
                  className="p-3.5 rounded-[12px] border border-[#ECECEC] bg-white space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {d.channel === 'EMAIL' ? (
                        <Mail className="h-4 w-4 text-primary-700 shrink-0" />
                      ) : (
                        <Phone className="h-4 w-4 text-primary-700 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-ink-900">
                          {d.channel} · {d.destinationMasked}
                        </p>
                        <p className="text-[11px] text-ink-500 tabular-nums">
                          Attempts: {d.attempts}
                        </p>
                      </div>
                    </div>
                    <StatusChip
                      label={d.status}
                      status={
                        d.status === 'SENT'
                          ? 'active'
                          : d.status === 'FAILED'
                          ? 'failed'
                          : 'submitted'
                      }
                    />
                  </div>
                  {d.error && (
                    <p className="text-[12px] text-danger bg-[#FDECEC] px-2.5 py-1.5 rounded-[8px]">
                      {d.error}
                    </p>
                  )}
                  {d.status === 'FAILED' && (
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                        loading={retryingLogId === d.logId}
                        onClick={() => handleRetryChannel(d)}
                      >
                        Retry
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="p-4 rounded-[14px] border border-[#F5D692] bg-[#FFF7EA] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[13px] font-bold text-ink-900">
                    Show credentials (one-time access)
                  </h3>
                  <p className="text-[12px] text-ink-600 mt-0.5">
                    Revealed credentials are audited and cannot be retrieved again after closing or viewing.
                  </p>
                </div>
              </div>

              {resultState.revealedCredentials ? (
                <div className="space-y-3 pt-1">
                  <div className="p-3 rounded-[10px] bg-white border border-[#ECECEC] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-500">
                        Username
                      </p>
                      <p className="text-[14px] font-bold text-ink-900 font-mono truncate mt-0.5">
                        {resultState.revealedCredentials.username ||
                          resultState.user.username}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={
                        copiedField === 'user' ? (
                          <Check className="h-3.5 w-3.5 text-[#1D7340]" />
                        ) : undefined
                      }
                      onClick={() =>
                        handleCopyText(
                          resultState.revealedCredentials!.username ||
                            resultState.user.username,
                          'user'
                        )
                      }
                    >
                      {copiedField === 'user' ? 'Copied' : 'Copy'}
                    </Button>
                  </div>

                  <div className="p-3 rounded-[10px] bg-white border border-[#ECECEC] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-500">
                        Temporary Password (72h validity)
                      </p>
                      <p className="text-[14px] font-bold text-ink-900 font-mono truncate mt-0.5">
                        {showRevealedPassword
                          ? resultState.revealedCredentials.temporaryPassword
                          : '••••••••••••'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowRevealedPassword((v) => !v)}
                        aria-label="Toggle temporary password visibility"
                        className="p-1.5 rounded-[8px] text-ink-500 hover:bg-[#F4F4F5] cursor-pointer"
                      >
                        {showRevealedPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={
                          copiedField === 'pwd' ? (
                            <Check className="h-3.5 w-3.5 text-[#1D7340]" />
                          ) : undefined
                        }
                        onClick={() =>
                          handleCopyText(
                            resultState.revealedCredentials!.temporaryPassword,
                            'pwd'
                          )
                        }
                      >
                        {copiedField === 'pwd' ? 'Copied' : 'Copy'}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : resultState.canRevealOnce ? (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Eye className="h-3.5 w-3.5" />}
                  loading={revealCredentialsMutation.isPending}
                  onClick={() =>
                    revealCredentialsMutation.mutate(resultState.user.id)
                  }
                >
                  Show credentials once
                </Button>
              ) : (
                <p className="text-[12px] text-ink-600">
                  Credentials have already been revealed or expired. Click Resend credentials on the user row to issue a fresh set.
                </p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* View Profile Drawer */}
      <Drawer
        open={Boolean(profileUser)}
        onClose={() => {
          setProfileUser(null);
          if (searchParams.has('highlightUserId')) {
            const next = new URLSearchParams(searchParams);
            next.delete('highlightUserId');
            setSearchParams(next, { replace: true });
          }
        }}
        title={profileUser?.fullName ?? 'User Profile'}
        subtitle={
          profileUser
            ? `${profileUser.employeeCode || 'No Code'} · ${profileUser.designation}`
            : undefined
        }
        width="lg"
        footer={
          profileUser && (() => {
            const profileCrossCourse =
              !isSuperAdmin && scopeService.isCrossCourseUser(profileUser);
            const canManageProfile =
              isSuperAdmin ||
              (!profileUser.roles.includes('SUPER_ADMIN') &&
                !profileUser.roles.includes('COLLEGE_ADMIN') &&
                !profileCrossCourse);
            return (
              <div className="flex items-center justify-between w-full gap-2 flex-wrap">
                <Button variant="secondary" onClick={() => setProfileUser(null)}>
                  Close
                </Button>
                <div className="flex items-center gap-2 flex-wrap">
                  {profileCrossCourse && (
                    <span className="text-[12px] text-ink-500">
                      Also assigned to another course. Only the Super Admin can change this user.
                    </span>
                  )}
                  {canResendCredentials &&
                    canManageProfile &&
                    currentUser?.id !== profileUser.id &&
                    profileUser.accountStatus !== 'inactive' && (
                      <Button
                        variant="secondary"
                        leftIcon={<Mail className="h-4 w-4" />}
                        loading={resendCredentialsMutation.isPending}
                        onClick={() => resendCredentialsMutation.mutate(profileUser)}
                      >
                        Resend credentials
                      </Button>
                    )}
                  {profileUser.accountStatus === 'locked' && canManageProfile && (
                    <Button
                      variant="secondary"
                      leftIcon={<ShieldCheck className="h-4 w-4" />}
                      loading={unlockMutation.isPending}
                      onClick={() => unlockMutation.mutate(profileUser.id)}
                    >
                      Unlock account
                    </Button>
                  )}
                  {canManageProfile && (
                    <Button
                      leftIcon={<Pencil className="h-4 w-4" />}
                      onClick={() => {
                        const target = profileUser;
                        setProfileUser(null);
                        openEditDrawer(target);
                      }}
                    >
                      Edit account
                    </Button>
                  )}
                </div>
              </div>
            );
          })()
        }
      >
        {profileUser && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4 p-4 rounded-[14px] bg-[#FAFAFA] border border-[#ECECEC]">
              <div className="flex items-center gap-3 min-w-0">
                <UserAvatar
                  userId={profileUser.id}
                  name={profileUser.fullName}
                  size="lg"
                />
                <div className="min-w-0">
                  <p className="text-[16px] font-bold text-ink-900 truncate">
                    {profileUser.fullName}
                  </p>
                  <p className="text-[13px] text-ink-500 truncate">
                    {profileUser.email}
                  </p>
                </div>
              </div>
              <StatusChip
                label={STATUS_LABELS[getEffectiveAccountStatus(profileUser)]}
                status={getEffectiveAccountStatus(profileUser)}
              />
            </div>

            <Tabs
              activeTab={profileTab}
              onChange={(tabId) =>
                setProfileTab(tabId as 'overview' | 'notifications' | 'signins')
              }
              tabs={[
                { id: 'overview', label: 'Overview & Scopes' },
                {
                  id: 'notifications',
                  label: 'Delivery History',
                  count: profileNotifications.length,
                },
                {
                  id: 'signins',
                  label: 'Sign-in History',
                  count: profileLoginEvents.length,
                },
              ]}
            />

            {profileTab === 'overview' && (
              <div className="space-y-5">
                <dl className="grid grid-cols-2 gap-4 text-[13px]">
                  <div>
                    <dt className="text-ink-500">Department</dt>
                    <dd className="font-bold text-ink-900 mt-0.5">
                      {profileUser.department}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Mobile</dt>
                    <dd className="font-bold text-ink-900 mt-0.5 tabular-nums">
                      {profileUser.phone || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Employee Code</dt>
                    <dd className="font-bold text-ink-900 mt-0.5">
                      {profileUser.employeeCode || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-500">Last Sign-in</dt>
                    <dd className="font-bold text-ink-900 mt-0.5">
                      {profileUser.lastLoginAt
                        ? formatDateTime(profileUser.lastLoginAt)
                        : 'Never signed in'}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2 pt-3 border-t border-[#ECECEC]">
                  <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                    Assigned Roles
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {profileUser.roles.map((r) => (
                      <Badge key={r} variant="primary">
                        {ROLE_LABELS[r]}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-[#ECECEC]">
                  <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                    Data Scope Assignments
                  </h3>
                  {profileUser.roles.includes('SUPER_ADMIN') ? (
                    <p className="text-[13px] text-ink-600">
                      Full institution-wide scope enabled by administrative role.
                    </p>
                  ) : (() => {
                    const visibleScopes = isSuperAdmin
                      ? profileUser.scopes
                      : profileUser.scopes.filter((sc) => {
                          if (sc.scopeType === 'course') return courseMap.has(sc.scopeRecordId);
                          if (sc.scopeType === 'semester') return semesterMap.has(sc.scopeRecordId);
                          if (sc.scopeType === 'division') return divisionMap.has(sc.scopeRecordId);
                          if (sc.scopeType === 'subject') return subjectMap.has(sc.scopeRecordId);
                          return sc.scopeType === 'year';
                        });
                    if (visibleScopes.length === 0) {
                      return (
                        <p className="text-[13px] text-ink-500">
                          No active scopes assigned in this portal yet.
                        </p>
                      );
                    }
                    return (
                      <ul className="space-y-2">
                        {visibleScopes.map((sc) => (
                          <li
                            key={sc.id}
                            className="flex items-center justify-between gap-2 p-3 rounded-[12px] border border-[#ECECEC] bg-white text-[13px]"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-ink-900 truncate">
                                {sc.scopeLabel}
                              </p>
                              <p className="text-[12px] text-ink-500">
                                Valid {sc.validFrom} to {sc.validTo ?? 'Open'}
                              </p>
                            </div>
                            <Badge variant="outline">
                              {sc.scopeType.toUpperCase()}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                </div>
              </div>
            )}

            {profileTab === 'notifications' && (
              <div className="space-y-2">
                {profileNotifications.length === 0 ? (
                  <p className="text-[13px] text-ink-500 py-4">
                    No email or SMS notifications dispatched yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {profileNotifications.map((log) => (
                      <li
                        key={log.id}
                        className="p-3 rounded-[12px] border border-[#ECECEC] bg-white text-[13px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-bold text-ink-900">
                            <Mail className="h-3.5 w-3.5 text-primary-600" />
                            {(log.channel ?? 'EMAIL')} · {log.notificationType.replace(/_/g, ' ')}
                          </span>
                          <StatusChip
                            label={log.deliveryStatus}
                            status={
                              log.deliveryStatus === 'SENT'
                                ? 'active'
                                : log.deliveryStatus === 'FAILED'
                                ? 'failed'
                                : 'submitted'
                            }
                          />
                        </div>
                        <p className="text-ink-700">{log.subject}</p>
                        {log.failureReason && (
                          <p className="text-[12px] text-danger">{log.failureReason}</p>
                        )}
                        <p className="text-[11px] text-ink-500 tabular-nums">
                          {formatDateTime(log.sentAt)} · {log.recipientEmail}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {profileTab === 'signins' && (
              <div className="space-y-2">
                {profileSigninsLoading ? (
                  <p className="text-[13px] text-ink-500 py-4">
                    Loading sign-in history...
                  </p>
                ) : profileLoginEvents.length === 0 ? (
                  <p className="text-[13px] text-ink-500 py-4">
                    No sign-in events recorded for this account yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {profileLoginEvents.map((ev) => {
                      const isFail =
                        ev.eventType === 'LOGIN_FAILURE' ||
                        ev.eventType === 'ACCOUNT_LOCKED' ||
                        ev.eventType === 'OTP_FAILED' ||
                        ev.eventType === 'ACTIVATION_FAILED';
                      return (
                        <li
                          key={ev.id}
                          className="p-3 rounded-[12px] border border-[#ECECEC] bg-white text-[13px] space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-ink-900">
                              <History className="h-3.5 w-3.5 text-ink-500" />
                              {ev.eventType.replace(/_/g, ' ')}
                            </span>
                            <StatusChip
                              label={isFail ? 'Failure' : 'Recorded'}
                              status={isFail ? 'failed' : 'active'}
                            />
                          </div>
                          <p className="text-[12px] text-ink-600">
                            Method: {ev.method}
                            {ev.failureReason ? ` · Reason: ${ev.failureReason}` : ''}
                          </p>
                          <p className="text-[11px] text-ink-500 tabular-nums">
                            {formatDateTime(ev.createdAt)} · IP {ev.ipAddress ?? '—'} ·{' '}
                            {ev.deviceLabel ?? 'Unknown browser'}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Activate / Deactivate ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(statusConfirm)}
        onClose={() => setStatusConfirm(null)}
        onConfirm={() => {
          if (statusConfirm) {
            toggleStatusMutation.mutate({
              userId: statusConfirm.user.id,
              nextStatus: statusConfirm.nextStatus,
            });
          }
        }}
        title={
          statusConfirm?.nextStatus === 'inactive'
            ? `Deactivate ${statusConfirm.user.fullName}?`
            : `Activate ${statusConfirm?.user.fullName}?`
        }
        description={
          statusConfirm?.nextStatus === 'inactive'
            ? 'Deactivated users are immediately blocked from signing in to the portal while keeping their historical audit and submission records intact.'
            : 'Restores active portal access for this user.'
        }
        confirmLabel={
          statusConfirm?.nextStatus === 'inactive'
            ? 'Deactivate user'
            : 'Activate user'
        }
        variant={statusConfirm?.nextStatus === 'inactive' ? 'danger' : 'primary'}
        loading={toggleStatusMutation.isPending}
      >
        {statusConfirm?.nextStatus === 'inactive' && (
          <div className="flex items-start gap-2 p-2.5 rounded-[10px] bg-[#FEF3DA] text-[12px] text-[#8B5900]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Any attempt to sign in with {statusConfirm.user.email} will be rejected until reactivated.
            </span>
          </div>
        )}
      </ConfirmDialog>

      {/* Course Reassignment ConfirmDialog for existing College Admin */}
      <ConfirmDialog
        open={courseChangeConfirmOpen}
        onClose={() => setCourseChangeConfirmOpen(false)}
        onConfirm={() => {
          setCourseChangeConfirmOpen(false);
          saveUserMutation.mutate();
        }}
        title={`Reassign ${draft.fullName || 'College Admin'}'s course?`}
        description="Changing this College Admin's course immediately switches all data, analytics, exams, and users they can access. Continue?"
        confirmLabel="Confirm course change"
        variant="primary"
        loading={saveUserMutation.isPending}
      />
    </div>
  );
};
