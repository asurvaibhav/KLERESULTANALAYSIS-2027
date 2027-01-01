import React, { useEffect, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, Loader2, Trash2, Upload } from 'lucide-react';
import { StatusChip, UserAvatar } from '@/src/components/ui';
import { cn } from '@/src/lib/format';
import { ROLE_LABELS } from '@/src/lib/permissions';
import { profileMediaService, type ProfileMediaKind } from '@/src/services/profileMediaService';
import type { PortalScopeSummary } from '@/src/services/scopeService';
import type { AuthUser } from '@/src/types';

export interface ProfileBannerProps {
  user: AuthUser;
  scopeSummary: PortalScopeSummary;
  canEdit: boolean;
  savingKind: ProfileMediaKind | null;
  inlineError: string;
  liveAnnouncement: string;
  bannerTriggerRef: React.RefObject<HTMLButtonElement | null>;
  avatarTriggerRef: React.RefObject<HTMLButtonElement | null>;
  onSelectFile: (kind: ProfileMediaKind, file: File) => void;
  onRequestRemove: (kind: ProfileMediaKind) => void;
}

const ACCEPTED_MIME_TYPES = 'image/jpeg,image/png,image/webp';

export const ProfileBanner: React.FC<ProfileBannerProps> = ({
  user,
  scopeSummary,
  canEdit,
  savingKind,
  inlineError,
  liveAnnouncement,
  bannerTriggerRef,
  avatarTriggerRef,
  onSelectFile,
  onRequestRemove,
}) => {
  const [bannerUrl, setBannerUrl] = useState<string | null>(() =>
    profileMediaService.get(user.id, 'banner')
  );
  const [bannerPosition, setBannerPosition] = useState<string>(() =>
    profileMediaService.getBannerPosition(user.id)
  );
  const [hasAvatar, setHasAvatar] = useState<boolean>(() =>
    Boolean(profileMediaService.get(user.id, 'avatar')) || Boolean(user.hasAvatar)
  );
  const [bannerLoadedUrl, setBannerLoadedUrl] = useState<string | null>(null);
  const [bannerFailedUrl, setBannerFailedUrl] = useState<string | null>(null);

  const [openMenu, setOpenMenu] = useState<ProfileMediaKind | null>(null);
  const [dragOverKind, setDragOverKind] = useState<ProfileMediaKind | null>(null);

  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBannerUrl(profileMediaService.get(user.id, 'banner'));
    setBannerPosition(
      user.bannerPosition ?? profileMediaService.getBannerPosition(user.id)
    );
    setHasAvatar(
      Boolean(profileMediaService.get(user.id, 'avatar')) || Boolean(user.hasAvatar)
    );
    setBannerFailedUrl(null);

    if (profileMediaService.isApiMode()) {
      void profileMediaService
        .load(user.id, 'banner', user.bannerUpdatedAt)
        .then((url) => {
          if (!cancelled) {
            setBannerFailedUrl(null);
            setBannerUrl(url);
            setBannerPosition(profileMediaService.getBannerPosition(user.id));
          }
        });
      void profileMediaService
        .load(user.id, 'avatar', user.avatarUpdatedAt)
        .then((url) => {
          if (!cancelled) {
            setHasAvatar(Boolean(url));
          }
        });
    }

    const unsub = profileMediaService.subscribe((changedUserId, kind) => {
      if (changedUserId !== user.id) return;
      if (kind === 'banner') {
        setBannerFailedUrl(null);
        const cached = profileMediaService.get(user.id, 'banner');
        setBannerUrl(cached);
        setBannerPosition(profileMediaService.getBannerPosition(user.id));
        if (!cached && profileMediaService.isApiMode()) {
          void profileMediaService.load(user.id, 'banner').then((url) => {
            if (!cancelled) {
              setBannerUrl(url);
            }
          });
        }
      } else if (kind === 'avatar') {
        setHasAvatar(Boolean(profileMediaService.get(user.id, 'avatar')));
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [user.id, user.hasAvatar, user.avatarUpdatedAt, user.bannerUpdatedAt, user.bannerPosition]);

  // Close menus on outside click or Esc
  useEffect(() => {
    if (!openMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        bannerMenuRef.current?.contains(target) ||
        avatarMenuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        const closed = openMenu;
        setOpenMenu(null);
        if (closed === 'banner') bannerTriggerRef.current?.focus();
        if (closed === 'avatar') avatarTriggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu, bannerTriggerRef, avatarTriggerRef]);

  const effectiveBannerUrl =
    bannerUrl && bannerUrl !== bannerFailedUrl ? bannerUrl : null;
  const isBusy = savingKind !== null;

  const handleFileInputChange = (
    kind: ProfileMediaKind,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onSelectFile(kind, file);
    }
  };

  const handleDrop = (kind: ProfileMediaKind, e: React.DragEvent<HTMLDivElement>) => {
    if (!canEdit || isBusy) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOverKind(null);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(kind, file);
    }
  };

  const handleMenuKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    triggerRef: React.RefObject<HTMLButtonElement | null>
  ) => {
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    );
    if (items.length === 0) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(currentIdx + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(currentIdx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpenMenu(null);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpenMenu(null);
      triggerRef.current?.focus();
    }
  };

  return (
    <div className="relative">
      {/* Screen-reader live announcer for upload success & error states */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {canEdit && (
        <>
          <input
            ref={bannerInputRef}
            type="file"
            accept={ACCEPTED_MIME_TYPES}
            className="hidden"
            aria-label="Upload profile banner file"
            onChange={(e) => handleFileInputChange('banner', e)}
          />
          <input
            ref={avatarInputRef}
            type="file"
            accept={ACCEPTED_MIME_TYPES}
            className="hidden"
            aria-label="Upload profile picture file"
            onChange={(e) => handleFileInputChange('avatar', e)}
          />
        </>
      )}

      {/* 1.1 Banner area: 120px mobile, 160px tablet, 200px desktop */}
      <div
        data-testid="profile-banner-region"
        onDragOver={(e) => {
          if (!canEdit || isBusy) return;
          e.preventDefault();
          setDragOverKind('banner');
        }}
        onDragLeave={() => {
          if (dragOverKind === 'banner') setDragOverKind(null);
        }}
        onDrop={(e) => handleDrop('banner', e)}
        className={cn(
          'group/banner relative w-full h-[120px] md:h-[160px] lg:h-[200px] bg-primary-100 overflow-hidden select-none',
          dragOverKind === 'banner' && 'ring-2 ring-inset ring-primary-500'
        )}
      >
        {effectiveBannerUrl && (
          <img
            src={effectiveBannerUrl}
            alt={`${user.fullName} profile banner`}
            onLoad={() => setBannerLoadedUrl(effectiveBannerUrl)}
            onError={() => setBannerFailedUrl(effectiveBannerUrl)}
            style={{ objectPosition: bannerPosition }}
            className={cn(
              'h-full w-full object-cover transition-opacity duration-200 motion-reduce:transition-none',
              bannerLoadedUrl === effectiveBannerUrl ? 'opacity-100' : 'opacity-0'
            )}
          />
        )}

        {savingKind === 'banner' && (
          <div
            role="status"
            aria-label="Saving profile banner"
            className="absolute inset-0 bg-black/30 flex items-center justify-center z-10"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[12px] bg-white text-ink-900 text-[13px] font-bold shadow-card">
              <Loader2 className="h-4 w-4 animate-spin text-primary-600" />
              <span>Updating banner...</span>
            </div>
          </div>
        )}

        {canEdit && (
          <div
            ref={bannerMenuRef}
            className="absolute top-3 right-3 sm:top-4 sm:right-4 z-20"
          >
            <button
              ref={bannerTriggerRef}
              type="button"
              disabled={isBusy}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'banner'}
              aria-label="Change banner"
              onClick={() =>
                setOpenMenu((prev) => (prev === 'banner' ? null : 'banner'))
              }
              className={cn(
                'inline-flex items-center gap-2 min-h-[44px] sm:min-h-[36px] px-3.5 py-2 sm:py-1.5 rounded-[12px] bg-white border border-[#ECECEC] shadow-card text-[13px] font-bold text-ink-900 hover:bg-[#F7F7F8] hover:scale-[1.02] transition-all duration-150 motion-reduce:transition-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed',
                'max-lg:opacity-100 lg:opacity-0 lg:group-hover/banner:opacity-100 lg:focus-visible:opacity-100',
                openMenu === 'banner' && 'lg:opacity-100'
              )}
            >
              <ImageIcon className="h-4 w-4 text-ink-700 shrink-0" />
              <span>Change banner</span>
            </button>

            {openMenu === 'banner' && (
              <div
                role="menu"
                aria-label="Banner options"
                onKeyDown={(e) => handleMenuKeyDown(e, bannerTriggerRef)}
                className="absolute right-0 mt-2 w-48 bg-white rounded-[14px] border border-[#ECECEC] shadow-card-hover p-1.5 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  autoFocus
                  onClick={() => {
                    setOpenMenu(null);
                    bannerInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-[10px] text-[13px] font-bold text-ink-900 hover:bg-[#F7F7F8] cursor-pointer text-left"
                >
                  <Upload className="h-4 w-4 text-ink-500 shrink-0" />
                  <span>{effectiveBannerUrl ? 'Upload new banner' : 'Upload banner'}</span>
                </button>
                {effectiveBannerUrl && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      onRequestRemove('banner');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-[10px] text-[13px] font-bold text-danger hover:bg-[#FDECEC] cursor-pointer text-left"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 1.2 & 1.3 Avatar + Identity row */}
      <div className="px-6 pb-5">
        <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-5">
          {/* Avatar overlapping bottom edge of banner by half its height */}
          <div
            ref={avatarMenuRef}
            data-testid="profile-avatar-dropzone"
            onDragOver={(e) => {
              if (!canEdit || isBusy) return;
              e.preventDefault();
              e.stopPropagation();
              setDragOverKind('avatar');
            }}
            onDragLeave={() => {
              if (dragOverKind === 'avatar') setDragOverKind(null);
            }}
            onDrop={(e) => handleDrop('avatar', e)}
            className="relative -mt-[44px] sm:-mt-[56px] w-fit shrink-0 z-10"
          >
            <div
              className={cn(
                'relative rounded-full ring-4 ring-white shadow-card',
                dragOverKind === 'avatar' && 'ring-primary-500'
              )}
            >
              <UserAvatar
                userId={user.id}
                name={user.fullName}
                size="profile"
                loading="eager"
                className="border-0"
              />

              {savingKind === 'avatar' && (
                <div
                  role="status"
                  aria-label="Saving profile picture"
                  className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center"
                >
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                </div>
              )}
            </div>

            {canEdit && (
              <>
                <button
                  ref={avatarTriggerRef}
                  type="button"
                  disabled={isBusy}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'avatar'}
                  aria-label="Change profile picture"
                  onClick={() =>
                    setOpenMenu((prev) => (prev === 'avatar' ? null : 'avatar'))
                  }
                  className="absolute bottom-0 right-0 h-8 w-8 rounded-full bg-white border border-[#ECECEC] shadow-card flex items-center justify-center text-ink-700 hover:text-primary-700 hover:scale-105 transition-transform duration-150 motion-reduce:transition-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed before:content-[''] before:absolute before:-inset-1.5 sm:before:inset-0"
                >
                  <Camera className="h-4 w-4" />
                </button>

                {openMenu === 'avatar' && (
                  <div
                    role="menu"
                    aria-label="Profile picture options"
                    onKeyDown={(e) => handleMenuKeyDown(e, avatarTriggerRef)}
                    className="absolute left-0 mt-2 w-48 bg-white rounded-[14px] border border-[#ECECEC] shadow-card-hover p-1.5 z-30"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      autoFocus
                      onClick={() => {
                        setOpenMenu(null);
                        avatarInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-[10px] text-[13px] font-bold text-ink-900 hover:bg-[#F7F7F8] cursor-pointer text-left"
                    >
                      <Upload className="h-4 w-4 text-ink-500 shrink-0" />
                      <span>Upload photo</span>
                    </button>
                    {hasAvatar && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenu(null);
                          onRequestRemove('avatar');
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 sm:py-2 rounded-[10px] text-[13px] font-bold text-danger hover:bg-[#FDECEC] cursor-pointer text-left"
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>Remove photo</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Identity row (right of avatar on sm+, below banner) */}
          <div className="flex-1 min-w-0 sm:pt-3 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
            <div className="min-w-0">
              <h2
                title={user.fullName}
                className="text-[24px] leading-[30px] sm:text-[28px] sm:leading-[34px] font-extrabold text-ink-900 tracking-tight truncate"
              >
                {user.fullName}
              </h2>
              <p
                title={user.designation}
                className="text-[14px] leading-[20px] font-normal text-ink-500 truncate mt-0.5"
              >
                {user.designation}
              </p>
              <p
                title={user.department}
                className="text-[13px] leading-[18px] text-ink-500 truncate mt-0.5"
              >
                {user.department}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:justify-end shrink-0">
              {user.roles.map((r) => (
                <StatusChip key={r} label={ROLE_LABELS[r]} tone="primary" />
              ))}
              {scopeSummary.isSingleCourse && scopeSummary.courseCode && (
                <span
                  data-testid="profile-course-badge"
                  className="inline-flex items-center px-2.5 py-1 rounded-full bg-primary-100 text-primary-700 text-[12px] font-bold leading-none whitespace-nowrap"
                >
                  {scopeSummary.courseCode}
                </span>
              )}
            </div>
          </div>
        </div>

        {inlineError && (
          <p
            role="alert"
            className="mt-3 text-[13px] font-bold text-danger"
          >
            {inlineError}
          </p>
        )}
      </div>
    </div>
  );
};
