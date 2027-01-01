import React, { useEffect, useState } from 'react';
import { cn, getInitials } from '@/src/lib/format';
import { profileMediaService } from '@/src/services/profileMediaService';

const AVATAR_PALETTES = [
  'bg-[#FEEBD0] text-[#C96E10]',
  'bg-[#FDE6C4] text-[#9A5207]',
  'bg-[#E8F7EE] text-[#1D7340]',
  'bg-[#E9F2FB] text-[#245E96]',
  'bg-[#F3E9E2] text-[#6B4423]',
  'bg-[#ECECEC] text-[#3D3D3D]',
];

function pickPalette(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % AVATAR_PALETTES.length;
  }
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

export type UserAvatarSize = 'sm' | 'md' | 'lg' | 'xl' | 'profile';

export interface UserAvatarProps {
  userId?: number | null;
  name: string;
  size?: UserAvatarSize;
  showPhoto?: boolean;
  className?: string;
  alt?: string;
  loading?: 'lazy' | 'eager';
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-[13px]',
  lg: 'h-12 w-12 text-[15px]',
  xl: 'h-16 w-16 text-[18px]',
  profile: 'h-[88px] w-[88px] sm:h-[112px] sm:w-[112px] text-[24px] sm:text-[28px]',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  userId,
  name,
  size = 'md',
  showPhoto = true,
  className,
  alt,
  loading = 'lazy',
}) => {
  const [photoSrc, setPhotoSrc] = useState<string | null>(() =>
    showPhoto && userId ? profileMediaService.get(userId, 'avatar') : null
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!showPhoto || !userId) {
      setPhotoSrc(null);
      return;
    }
    let cancelled = false;
    setPhotoSrc(profileMediaService.get(userId, 'avatar'));
    if (profileMediaService.isApiMode()) {
      void profileMediaService.load(userId, 'avatar').then((url) => {
        if (!cancelled) {
          setFailedSrc(null);
          setPhotoSrc(url);
        }
      });
    }
    const unsub = profileMediaService.subscribe((changedUserId, kind) => {
      if (changedUserId === userId && kind === 'avatar') {
        setFailedSrc(null);
        const nextCached = profileMediaService.get(userId, 'avatar');
        setPhotoSrc(nextCached);
        if (!nextCached && profileMediaService.isApiMode()) {
          void profileMediaService.load(userId, 'avatar').then((url) => {
            if (!cancelled) {
              setPhotoSrc(url);
            }
          });
        }
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [userId, showPhoto]);

  const effectiveSrc = showPhoto && photoSrc && photoSrc !== failedSrc ? photoSrc : null;
  const initials = getInitials(name || 'User');

  return (
    <span
      title={name}
      aria-label={effectiveSrc ? undefined : name}
      className={cn(
        'relative inline-flex items-center justify-center rounded-full font-bold shrink-0 border-2 border-white select-none overflow-hidden',
        SIZE_CLASSES[size],
        pickPalette(name || 'User'),
        className
      )}
    >
      <span aria-hidden={Boolean(effectiveSrc)}>{initials}</span>
      {effectiveSrc && (
        <img
          src={effectiveSrc}
          alt={alt ?? name}
          loading={loading}
          onLoad={() => setLoadedSrc(effectiveSrc)}
          onError={() => setFailedSrc(effectiveSrc)}
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-200 motion-reduce:transition-none',
            loadedSrc === effectiveSrc ? 'opacity-100' : 'opacity-0'
          )}
        />
      )}
    </span>
  );
};
