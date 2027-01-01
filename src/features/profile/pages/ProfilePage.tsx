import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  RotateCcw,
  Save,
  User as UserIcon,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  Button,
  ConfirmDialog,
  Input,
  StatusChip,
  Tabs,
} from '@/src/components/ui';
import {
  evaluatePasswordStrength,
  PasswordStrength,
} from '@/src/features/auth/components/PasswordStrength';
import { ProfileBanner } from '@/src/features/profile/components/ProfileBanner';
import { ProfileCropModal } from '@/src/features/profile/components/ProfileCropModal';
import { formatDateTime } from '@/src/lib/format';
import { MOTION_DURATIONS } from '@/src/lib/motion';
import { ROLE_LABELS } from '@/src/lib/permissions';
import { api } from '@/src/services';
import { authService } from '@/src/services/authService';
import { getAppEnv } from '@/src/config/env';
import {
  blobToDataUrl,
  canOwnerEditProfileMedia,
  cropAndResizeImageToBlob,
  profileMediaService,
  validateProfileMediaFile,
  type CropAreaPixels,
  type ProfileMediaKind,
} from '@/src/services/profileMediaService';
import { scopeService } from '@/src/services/scopeService';
import {
  getSupabaseConnectionStatus,
  subscribeSupabaseConnectionStatus,
  verifySupabaseConnection,
  type SupabaseConnectionStatus,
} from '@/src/services/supabase/supabaseClient';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';

const profileSchema = z.object({
  fullName: z.string().trim().min(3, 'Full name must be at least 3 characters.'),
  email: z.string().trim().email('Enter a valid institutional email.'),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^[6-9]\d{9}$/.test(v),
      'Enter a valid 10-digit mobile number starting with 6–9.'
    ),
  employeeCode: z.string().trim().min(2, 'Employee code is required.'),
});

type ProfileValues = z.infer<typeof profileSchema>;

const securitySchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password.'),
    newPassword: z
      .string()
      .refine(
        (p) => evaluatePasswordStrength(p).passed === 5,
        'New password must satisfy all 5 security rules.'
      ),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

type SecurityValues = z.infer<typeof securitySchema>;

interface CropModalState {
  kind: ProfileMediaKind;
  file: File;
  imageSrc: string;
  isObjectUrl: boolean;
}

interface PendingCropAttempt {
  kind: ProfileMediaKind;
  file: File;
  cropPixels: CropAreaPixels;
  objectPosition: string;
  zoom: number;
}

export const ProfilePage: React.FC = () => {
  const { user, setSessionUser } = useAuthStore();
  const addToast = useUiStore((s) => s.addToast);
  const [searchParams, setSearchParams] = useSearchParams();
  const prefersReducedMotion = useReducedMotion();

  const activeTab = searchParams.get('tab') === 'security' ? 'security' : 'profile';
  const isAdmin =
    user?.roles?.includes('SUPER_ADMIN') || user?.roles?.includes('COLLEGE_ADMIN');
  const [connectionStatus, setConnectionStatus] = useState<SupabaseConnectionStatus>(
    () => getSupabaseConnectionStatus()
  );

  useEffect(() => {
    if (!isAdmin) return;
    const unsubscribe = subscribeSupabaseConnectionStatus(setConnectionStatus);
    void verifySupabaseConnection();
    return unsubscribe;
  }, [isAdmin]);

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [securityError, setSecurityError] = useState('');

  const [mediaError, setMediaError] = useState('');
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [savingKind, setSavingKind] = useState<ProfileMediaKind | null>(null);
  const [cropState, setCropState] = useState<CropModalState | null>(null);
  const [removeKind, setRemoveKind] = useState<ProfileMediaKind | null>(null);
  const [removingMedia, setRemovingMedia] = useState(false);

  const bannerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const avatarTriggerRef = useRef<HTMLButtonElement | null>(null);

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
    enabled: Boolean(user),
  });

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );

  const canEditMedia = useMemo(
    () => canOwnerEditProfileMedia(user, user?.id),
    [user]
  );

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      email: user?.email ?? '',
      phone: user?.phone ?? '',
      employeeCode: user?.employeeCode ?? '',
    },
  });

  useEffect(() => {
    if (user) {
      profileForm.reset({
        fullName: user.fullName,
        email: user.email,
        phone: user.phone ?? '',
        employeeCode: user.employeeCode,
      });
    }
  }, [
    user?.id,
    user?.fullName,
    user?.email,
    user?.phone,
    user?.employeeCode,
    profileForm,
  ]);

  const securityForm = useForm<SecurityValues>({
    resolver: zodResolver(securitySchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  const watchedNewPwd = securityForm.watch('newPassword');

  const closeCropModal = useCallback(() => {
    setCropState((prev) => {
      if (prev?.isObjectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(prev.imageSrc);
      }
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (cropState?.isObjectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(cropState.imageSrc);
      }
    };
  }, [cropState]);

  const handleSelectFile = useCallback(
    async (kind: ProfileMediaKind, file: File) => {
      if (!canEditMedia || !user) return;
      setMediaError('');
      setLiveAnnouncement('');

      const validation = await validateProfileMediaFile(file, kind);
      if (!validation.valid) {
        setMediaError(validation.error);
        setLiveAnnouncement(validation.error);
        addToast({
          title: 'Invalid image',
          description: validation.error,
          variant: 'error',
        });
        return;
      }

      let imageSrc: string;
      let isObjectUrl = false;
      if (typeof URL.createObjectURL === 'function') {
        imageSrc = URL.createObjectURL(file);
        isObjectUrl = true;
      } else {
        imageSrc = await blobToDataUrl(file);
      }

      setCropState({ kind, file, imageSrc, isObjectUrl });
    },
    [canEditMedia, user, addToast]
  );

  const runCropAndUpload = useCallback(
    async (attempt: PendingCropAttempt) => {
      if (!user) return;
      setMediaError('');
      setSavingKind(attempt.kind);
      try {
        const { blob } = await cropAndResizeImageToBlob({
          file: attempt.file,
          kind: attempt.kind,
          cropPixels: attempt.cropPixels,
        });
        const result = await profileMediaService.upload(
          attempt.kind,
          blob,
          {
            croppedAreaPixels: attempt.cropPixels,
            objectPosition: attempt.objectPosition,
            zoom: attempt.zoom,
          },
          user
        );

        closeCropModal();

        if (result.quotaExceeded) {
          const msg =
            'This browser could not store the picture permanently. Use a smaller image.';
          setMediaError(msg);
          setLiveAnnouncement(msg);
          addToast({
            title: 'Storage limit reached',
            description: msg,
            variant: 'warning',
          });
        } else {
          const successTitle =
            attempt.kind === 'avatar'
              ? 'Profile picture updated'
              : 'Profile banner updated';
          setLiveAnnouncement(successTitle);
          addToast({
            title: successTitle,
            variant: 'success',
          });
        }
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Unable to save image.';
        setMediaError(errMsg);
        setLiveAnnouncement(errMsg);
        addToast({
          title: 'Upload failed',
          description: errMsg,
          variant: 'error',
          action: {
            label: 'Retry',
            onClick: () => {
              void runCropAndUpload(attempt);
            },
          },
        });
      } finally {
        setSavingKind(null);
      }
    },
    [user, addToast, closeCropModal]
  );

  const handleCropSave = useCallback(
    async (cropPixels: CropAreaPixels, objectPosition: string, zoom: number) => {
      if (!cropState) return;
      await runCropAndUpload({
        kind: cropState.kind,
        file: cropState.file,
        cropPixels,
        objectPosition,
        zoom,
      });
    },
    [cropState, runCropAndUpload]
  );

  const runRemoveMedia = useCallback(
    async (kind: ProfileMediaKind) => {
      if (!user) return;
      setMediaError('');
      setRemovingMedia(true);
      setSavingKind(kind);
      try {
        await profileMediaService.remove(kind, user);
        setRemoveKind(null);
        const msg =
          kind === 'avatar'
            ? 'Profile picture removed'
            : 'Profile banner removed';
        setLiveAnnouncement(msg);
        addToast({
          title: msg,
          variant: 'info',
        });
      } catch (err) {
        const errMsg =
          err instanceof Error ? err.message : 'Unable to remove image.';
        setMediaError(errMsg);
        setLiveAnnouncement(errMsg);
        addToast({
          title: 'Removal failed',
          description: errMsg,
          variant: 'error',
          action: {
            label: 'Retry',
            onClick: () => {
              void runRemoveMedia(kind);
            },
          },
        });
      } finally {
        setRemovingMedia(false);
        setSavingKind(null);
      }
    },
    [user, addToast]
  );

  if (!user) return null;

  const handleProfileSave = async (values: ProfileValues) => {
    setProfileError('');
    try {
      const updated = await authService.updateProfile(user.id, {
        fullName: values.fullName,
        email: values.email,
        phone: values.phone || undefined,
        employeeCode: values.employeeCode,
      });
      setSessionUser(updated);
      addToast({
        title: 'Profile updated',
        description: 'Your personal details have been saved.',
        variant: 'success',
      });
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Unable to save profile.'
      );
    }
  };

  const handlePasswordChange = async (values: SecurityValues) => {
    setSecurityError('');
    try {
      const res = await authService.changePassword(
        user.id,
        values.currentPassword,
        values.newPassword
      );
      securityForm.reset();
      addToast({
        title: 'Password updated',
        description: res.message,
        variant: 'success',
      });
    } catch (err) {
      setSecurityError(
        err instanceof Error ? err.message : 'Unable to update password.'
      );
    }
  };

  const cropReturnFocusRef =
    cropState?.kind === 'banner' ? bannerTriggerRef : avatarTriggerRef;

  return (
    <div className="space-y-6 max-w-[1440px]">
      <PageHeader
        title="My Profile"
        subtitle="Manage your institutional details, password, and account preferences."
        breadcrumbs={[
          { label: 'KLE College, Belagavi', to: '/dashboard' },
          { label: 'My Profile' },
        ]}
      />

      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: MOTION_DURATIONS.base }}
        className="w-full bg-white rounded-[20px] border border-[#EDEDED] shadow-card overflow-hidden"
      >
        <ProfileBanner
          user={user}
          scopeSummary={scopeSummary}
          canEdit={canEditMedia}
          savingKind={savingKind}
          inlineError={mediaError}
          liveAnnouncement={liveAnnouncement}
          bannerTriggerRef={bannerTriggerRef}
          avatarTriggerRef={avatarTriggerRef}
          onSelectFile={(kind, file) => {
            void handleSelectFile(kind, file);
          }}
          onRequestRemove={(kind) => setRemoveKind(kind)}
        />

        <div className="px-6 border-t border-[#ECECEC]">
          <Tabs
            activeTab={activeTab}
            onChange={(tabId) => {
              if (tabId === 'security') {
                setSearchParams({ tab: 'security' }, { replace: true });
              } else {
                setSearchParams({}, { replace: true });
              }
            }}
            tabs={[
              {
                id: 'profile',
                label: 'Profile',
                icon: <UserIcon className="h-4 w-4" />,
              },
              {
                id: 'security',
                label: 'Security',
                icon: <Lock className="h-4 w-4" />,
              },
            ]}
            className="border-b-0 pt-2"
          />
        </div>

        <div className="p-6 border-t border-[#ECECEC]">
          {activeTab === 'profile' ? (
            <div className="grid grid-cols-1 min-[900px]:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] gap-6 lg:gap-8 items-start">
              {/* Left column: Personal Details form */}
              <form
                onSubmit={profileForm.handleSubmit(handleProfileSave)}
                className="space-y-4"
                noValidate
              >
                <div>
                  <h3 className="text-[18px] font-bold text-ink-900">
                    Personal Details
                  </h3>
                  <p className="text-[13px] text-ink-500 mt-0.5">
                    Changes apply immediately across your active session.
                  </p>
                </div>

                {profileError && (
                  <div
                    role="alert"
                    className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
                  >
                    {profileError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Full Name"
                    required
                    leftIcon={<UserIcon className="h-4 w-4" />}
                    error={profileForm.formState.errors.fullName?.message}
                    {...profileForm.register('fullName')}
                  />
                  <Input
                    label="Employee Code"
                    required
                    leftIcon={<UserIcon className="h-4 w-4" />}
                    error={profileForm.formState.errors.employeeCode?.message}
                    {...profileForm.register('employeeCode')}
                  />
                  <Input
                    label="Institutional Email"
                    type="email"
                    required
                    leftIcon={<Mail className="h-4 w-4" />}
                    error={profileForm.formState.errors.email?.message}
                    {...profileForm.register('email')}
                  />
                  <Input
                    label="Mobile Number"
                    leftIcon={<Phone className="h-4 w-4" />}
                    placeholder="9845012345"
                    error={profileForm.formState.errors.phone?.message}
                    {...profileForm.register('phone')}
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <Button
                    type="submit"
                    leftIcon={<Save className="h-4 w-4" />}
                    loading={profileForm.formState.isSubmitting}
                  >
                    Save changes
                  </Button>
                </div>
              </form>

              {/* Right column: Key-value summary (hairline separated, no nested cards) */}
              <div className="min-[900px]:border-l min-[900px]:border-[#ECECEC] min-[900px]:pl-7 max-[899px]:border-t max-[899px]:border-[#ECECEC] max-[899px]:pt-6 space-y-5">
                <h3 className="text-[15px] font-bold text-ink-900">
                  Institutional Access
                </h3>

                <dl className="space-y-4">
                  <div className="space-y-1.5">
                    <dt className="text-[12px] font-normal text-ink-500">
                      Assigned Roles
                    </dt>
                    <dd className="flex flex-wrap gap-1.5">
                      {user.roles.map((r) => (
                        <StatusChip
                          key={r}
                          label={ROLE_LABELS[r]}
                          tone="primary"
                        />
                      ))}
                    </dd>
                  </div>

                  <div className="pt-3 border-t border-[#ECECEC] space-y-1.5">
                    <dt className="text-[12px] font-normal text-ink-500">
                      Academic Assignment Scope
                    </dt>
                    <dd data-testid="profile-scope-value">
                      {scopeSummary.isSuperAdmin ? (
                        <span className="text-[14px] font-bold text-ink-900">
                          All courses
                        </span>
                      ) : user.scopes.length > 0 ? (
                        <ul className="space-y-1.5">
                          {user.scopes.map((sc) => (
                            <li
                              key={sc.id}
                              className="text-[14px] font-bold text-ink-900 leading-[20px]"
                            >
                              {sc.scopeLabel}
                            </li>
                          ))}
                        </ul>
                      ) : scopeSummary.courseCode ? (
                        <span className="text-[14px] font-bold text-ink-900">
                          {scopeSummary.courseCode}
                          {scopeSummary.courseName
                            ? ` — ${scopeSummary.courseName}`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-[14px] font-bold text-ink-500">
                          No active course scope
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="pt-3 border-t border-[#ECECEC] space-y-1">
                    <dt className="text-[12px] font-normal text-ink-500">
                      Last signed in
                    </dt>
                    <dd className="text-[14px] font-bold text-ink-900 tabular-nums">
                      {formatDateTime(user.lastLoginAt)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 min-[900px]:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] gap-6 lg:gap-8 items-start">
              {/* Left column: Change Password form */}
              <form
                onSubmit={securityForm.handleSubmit(handlePasswordChange)}
                className="space-y-4"
                noValidate
              >
                <div>
                  <h3 className="text-[18px] font-bold text-ink-900">
                    Change Password
                  </h3>
                  <p className="text-[13px] text-ink-500 mt-0.5">
                    Choose a strong password that meets all institutional security requirements.
                  </p>
                </div>

                {securityError && (
                  <div
                    role="alert"
                    className="p-3 rounded-[12px] bg-[#FDECEC] border border-[#F5CACA] text-[13px] text-danger font-bold"
                  >
                    {securityError}
                  </div>
                )}

                <Input
                  label="Current Password"
                  type={showCurrent ? 'text' : 'password'}
                  required
                  leftIcon={<Lock className="h-4 w-4" />}
                  error={securityForm.formState.errors.currentPassword?.message}
                  {...securityForm.register('currentPassword')}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowCurrent((p) => !p)}
                      aria-label={
                        showCurrent
                          ? 'Hide current password'
                          : 'Show current password'
                      }
                      className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
                    >
                      {showCurrent ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  }
                />

                <div>
                  <Input
                    label="New Password"
                    type={showNew ? 'text' : 'password'}
                    required
                    leftIcon={<Lock className="h-4 w-4" />}
                    error={securityForm.formState.errors.newPassword?.message}
                    {...securityForm.register('newPassword')}
                    rightElement={
                      <button
                        type="button"
                        onClick={() => setShowNew((p) => !p)}
                        aria-label={
                          showNew ? 'Hide new password' : 'Show new password'
                        }
                        className="p-1 text-ink-500 hover:text-ink-900 cursor-pointer"
                      >
                        {showNew ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    }
                  />
                  <PasswordStrength password={watchedNewPwd} />
                </div>

                <Input
                  label="Confirm New Password"
                  type={showNew ? 'text' : 'password'}
                  required
                  leftIcon={<Lock className="h-4 w-4" />}
                  error={securityForm.formState.errors.confirmPassword?.message}
                  {...securityForm.register('confirmPassword')}
                />

                <div className="pt-2 flex justify-end">
                  <Button
                    type="submit"
                    leftIcon={<Lock className="h-4 w-4" />}
                    loading={securityForm.formState.isSubmitting}
                  >
                    Update password
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      </motion.div>

      {isAdmin && connectionStatus === 'connected' && (
        <p className="text-[11px] font-mono text-ink-400 text-center pt-2">
          Connected to Supabase: {getAppEnv().projectHost}
        </p>
      )}

      <ProfileCropModal
        open={Boolean(cropState)}
        kind={cropState?.kind ?? 'avatar'}
        imageSrc={cropState?.imageSrc ?? null}
        saving={savingKind !== null}
        returnFocusRef={cropReturnFocusRef}
        onCancel={closeCropModal}
        onSave={(cropPixels, objectPosition, zoom) => {
          void handleCropSave(cropPixels, objectPosition, zoom);
        }}
      />

      <ConfirmDialog
        open={removeKind !== null}
        onClose={() => {
          if (!removingMedia) setRemoveKind(null);
        }}
        onConfirm={() => {
          if (removeKind) {
            void runRemoveMedia(removeKind);
          }
        }}
        title={
          removeKind === 'banner'
            ? 'Remove profile banner'
            : 'Remove profile picture'
        }
        description={
          removeKind === 'banner'
            ? 'Remove your custom profile banner and restore the default header background?'
            : 'Remove your profile picture and revert to your initials badge?'
        }
        confirmLabel="Remove"
        cancelLabel="Cancel"
        variant="danger"
        loading={removingMedia}
      />
    </div>
  );
};
