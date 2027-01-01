import { auditService } from '@/src/services/auditService';
import {
  getSingleSupabaseClient,
  mapPostgresError,
  mapSupabaseContextToAuthUser,
  resolveRemoteUserId,
} from '@/src/services/supabase/supabaseClient';
import type { AuthUser } from '@/src/types';

export type ProfileMediaKind = 'avatar' | 'banner';

export type AllowedMediaMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface CropAreaPixels {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropMetadata {
  croppedAreaPixels?: CropAreaPixels;
  objectPosition?: string;
  zoom?: number;
}

export type MediaValidationResult =
  | {
      valid: true;
      mimeType: AllowedMediaMime;
      width: number;
      height: number;
    }
  | {
      valid: false;
      error: string;
    };

export const PROFILE_MEDIA_LIMITS = {
  avatar: {
    maxBytes: 2 * 1024 * 1024,
    maxBytesLabel: '2 MB',
    minWidth: 200,
    minHeight: 200,
    outputWidth: 512,
    outputHeight: 512,
    aspect: 1,
  },
  banner: {
    maxBytes: 5 * 1024 * 1024,
    maxBytesLabel: '5 MB',
    minWidth: 800,
    minHeight: 200,
    outputWidth: 1600,
    outputHeight: 400,
    aspect: 4,
  },
} as const;

export const MAX_IMAGE_MEGAPIXELS = 40_000_000;
const PROFILE_MEDIA_BUCKET = 'profile-media';

interface MediaCacheEntry {
  hasMedia: boolean | null;
  updatedAt: string | null;
  objectUrl: string | null;
  bannerPosition?: string;
}

// In-memory cache only (zero localStorage / sessionStorage persistence)
const mediaCache = new Map<string, MediaCacheEntry>();
const pendingLoads = new Map<string, Promise<string | null>>();
const actorNameToUserId = new Map<string, number>();
type MediaListener = (userId: number, kind: ProfileMediaKind) => void;
const mediaListeners = new Set<MediaListener>();

function emitMediaChange(userId: number, kind: ProfileMediaKind): void {
  for (const listener of mediaListeners) {
    listener(userId, kind);
  }
}

function revokeObjectUrlSafe(url: string | null | undefined): void {
  if (
    url &&
    url.startsWith('blob:') &&
    typeof URL !== 'undefined' &&
    typeof URL.revokeObjectURL === 'function'
  ) {
    URL.revokeObjectURL(url);
  }
}

function cacheKeyFor(userId: number, kind: ProfileMediaKind): string {
  return `${userId}:${kind}`;
}

function storagePathFor(authUuid: string, kind: ProfileMediaKind): string {
  return `${authUuid}/${kind}.webp`;
}

export function canOwnerEditProfileMedia(
  viewer: AuthUser | null | undefined,
  targetUserId?: number | null
): boolean {
  if (!viewer) return false;
  if (viewer.accountStatus !== 'active') return false;
  if (viewer.mustChangePassword) return false;
  if (targetUserId !== undefined && targetUserId !== null && viewer.id !== targetUserId) {
    return false;
  }
  return true;
}

export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedMediaMime | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export async function readFileHeaderBytes(blob: Blob, count = 16): Promise<Uint8Array> {
  const slice = blob.slice(0, count);
  if (typeof slice.arrayBuffer === 'function') {
    const buffer = await slice.arrayBuffer();
    return new Uint8Array(buffer);
  }
  return await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Could not read file header bytes.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('File read error.'));
    reader.readAsArrayBuffer(slice);
  });
}

export async function decodeImageDimensions(
  file: Blob
): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const result = { width: bitmap.width, height: bitmap.height };
    bitmap.close?.();
    return result;
  }

  if (typeof Image !== 'undefined' && typeof URL !== 'undefined') {
    const objectUrl = URL.createObjectURL(file);
    try {
      return await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () =>
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error('Could not decode image dimensions.'));
        img.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  throw new Error('Image decoding is unavailable in this environment.');
}

export function validateImageDimensions(
  width: number,
  height: number,
  kind: ProfileMediaKind
): { valid: true } | { valid: false; error: string } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { valid: false, error: 'Use a JPG, PNG or WebP image.' };
  }
  if (width * height > MAX_IMAGE_MEGAPIXELS) {
    return {
      valid: false,
      error: 'This image exceeds the 40 megapixel maximum.',
    };
  }
  const rules = PROFILE_MEDIA_LIMITS[kind];
  if (width < rules.minWidth || height < rules.minHeight) {
    return {
      valid: false,
      error:
        kind === 'avatar'
          ? 'Profile picture must be at least 200 × 200 px.'
          : 'Banner image must be at least 800 × 200 px.',
    };
  }
  return { valid: true };
}

export async function validateProfileMediaFile(
  file: File,
  kind: ProfileMediaKind,
  dimensionReader: (blob: Blob) => Promise<{ width: number; height: number }> = decodeImageDimensions
): Promise<MediaValidationResult> {
  const bytes = await readFileHeaderBytes(file, 16);
  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime) {
    return { valid: false, error: 'Use a JPG, PNG or WebP image.' };
  }

  const limits = PROFILE_MEDIA_LIMITS[kind];
  if (file.size > limits.maxBytes) {
    return {
      valid: false,
      error: `This image is too large (max ${limits.maxBytesLabel}).`,
    };
  }

  let dims: { width: number; height: number };
  try {
    dims = await dimensionReader(file);
  } catch {
    return { valid: false, error: 'Use a JPG, PNG or WebP image.' };
  }

  const dimCheck = validateImageDimensions(dims.width, dims.height, kind);
  if (!dimCheck.valid) {
    return { valid: false, error: dimCheck.error };
  }

  return {
    valid: true,
    mimeType: detectedMime,
    width: dims.width,
    height: dims.height,
  };
}

export async function cropAndResizeImageToBlob(params: {
  file: Blob;
  kind: ProfileMediaKind;
  cropPixels: CropAreaPixels;
  createCanvas?: (width: number, height: number) => HTMLCanvasElement;
  decodeBitmap?: (
    blob: Blob
  ) => Promise<{
    source: CanvasImageSource;
    width: number;
    height: number;
    cleanup: () => void;
  }>;
}): Promise<{ blob: Blob; mimeType: 'image/webp' | 'image/jpeg'; width: number; height: number }> {
  const { file, kind, cropPixels } = params;
  const { outputWidth, outputHeight } = PROFILE_MEDIA_LIMITS[kind];

  const defaultDecode = async (
    blob: Blob
  ): Promise<{
    source: CanvasImageSource;
    width: number;
    height: number;
    cleanup: () => void;
  }> => {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: 'from-image',
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    }
    const url = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  };

  const makeCanvas =
    params.createCanvas ??
    ((w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });

  const decoded = await (params.decodeBitmap ?? defaultDecode)(file);
  try {
    const canvas = makeCanvas(outputWidth, outputHeight);
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not prepare image canvas.');
    }

    const sx = Math.max(0, Math.round(cropPixels.x));
    const sy = Math.max(0, Math.round(cropPixels.y));
    const sw = Math.max(1, Math.round(cropPixels.width));
    const sh = Math.max(1, Math.round(cropPixels.height));

    ctx.clearRect(0, 0, outputWidth, outputHeight);
    ctx.drawImage(
      decoded.source,
      sx,
      sy,
      sw,
      sh,
      0,
      0,
      outputWidth,
      outputHeight
    );

    const encodeBlob = (mime: 'image/webp' | 'image/jpeg'): Promise<Blob | null> =>
      new Promise((resolve) => {
        canvas.toBlob((b) => resolve(b), mime, 0.85);
      });

    let exported = await encodeBlob('image/webp');
    let exportedMime: 'image/webp' | 'image/jpeg' = 'image/webp';
    if (!exported || (exported.type && exported.type !== 'image/webp')) {
      exported = await encodeBlob('image/jpeg');
      exportedMime = 'image/jpeg';
    }
    if (!exported) {
      throw new Error('Could not export cropped image.');
    }

    return {
      blob: exported,
      mimeType: exportedMime,
      width: outputWidth,
      height: outputHeight,
    };
  } finally {
    decoded.cleanup();
  }
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not encode image data URL.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Read error.'));
    reader.readAsDataURL(blob);
  });
}

export function registerActorName(actorName: string, userId: number): void {
  const key = actorName.trim().toLowerCase();
  if (key && Number.isFinite(userId)) {
    actorNameToUserId.set(key, userId);
  }
}

export function resolveUserIdByActorName(actorName: string): number | null {
  const trimmed = actorName.trim().toLowerCase();
  if (!trimmed) return null;
  return actorNameToUserId.get(trimmed) ?? null;
}

export const profileMediaService = {
  isApiMode(): boolean {
    return true;
  },

  subscribe(listener: MediaListener): () => void {
    mediaListeners.add(listener);
    return () => {
      mediaListeners.delete(listener);
    };
  },

  getUrl(
    userId: number | null | undefined,
    kind: ProfileMediaKind
  ): string | null {
    if (!userId || !Number.isFinite(userId)) return null;
    return mediaCache.get(cacheKeyFor(userId, kind))?.objectUrl ?? null;
  },

  get(userId: number | null | undefined, kind: ProfileMediaKind): string | null {
    if (!userId || !Number.isFinite(userId)) return null;
    return mediaCache.get(cacheKeyFor(userId, kind))?.objectUrl ?? null;
  },

  async load(
    userId: number | null | undefined,
    kind: ProfileMediaKind,
    updatedAt?: string | null
  ): Promise<string | null> {
    if (!userId || !Number.isFinite(userId)) return null;

    const key = cacheKeyFor(userId, kind);
    const existing = mediaCache.get(key);
    if (existing?.hasMedia === false && (!updatedAt || existing.updatedAt === updatedAt)) {
      return null;
    }
    if (existing?.objectUrl && (!updatedAt || existing.updatedAt === updatedAt)) {
      return existing.objectUrl;
    }

    const inflight = pendingLoads.get(key);
    if (inflight) {
      return inflight;
    }

    const task = (async () => {
      try {
        const authUuid = resolveRemoteUserId(userId);
        if (!authUuid || /^\d+$/.test(authUuid)) {
          return null;
        }
        const client = getSingleSupabaseClient();
        const path = storagePathFor(authUuid, kind);
        const { data: blob, error } = await client.storage
          .from(PROFILE_MEDIA_BUCKET)
          .download(path);

        if (error || !blob) {
          const prev = mediaCache.get(key);
          revokeObjectUrlSafe(prev?.objectUrl);
          mediaCache.set(key, {
            hasMedia: false,
            updatedAt: updatedAt ?? null,
            objectUrl: null,
            bannerPosition: prev?.bannerPosition,
          });
          return null;
        }

        const objectUrl =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(blob)
            : null;
        const prev = mediaCache.get(key);
        if (prev?.objectUrl && prev.objectUrl !== objectUrl) {
          revokeObjectUrlSafe(prev.objectUrl);
        }
        mediaCache.set(key, {
          hasMedia: Boolean(objectUrl),
          updatedAt: updatedAt ?? null,
          objectUrl,
          bannerPosition: prev?.bannerPosition,
        });
        return objectUrl;
      } catch {
        return null;
      } finally {
        pendingLoads.delete(key);
      }
    })();

    pendingLoads.set(key, task);
    return task;
  },

  getBannerPosition(userId: number | null | undefined): string {
    if (!userId || !Number.isFinite(userId)) return '50% 50%';
    return mediaCache.get(cacheKeyFor(userId, 'banner'))?.bannerPosition ?? '50% 50%';
  },

  syncProfileSummary(
    profile: Pick<
      AuthUser,
      | 'id'
      | 'fullName'
      | 'hasAvatar'
      | 'hasBanner'
      | 'avatarUpdatedAt'
      | 'bannerUpdatedAt'
      | 'bannerPosition'
    >
  ): void {
    if (profile.fullName) {
      registerActorName(profile.fullName, profile.id);
    }

    const avatarKey = cacheKeyFor(profile.id, 'avatar');
    const prevAvatar = mediaCache.get(avatarKey);
    if (profile.hasAvatar === false) {
      revokeObjectUrlSafe(prevAvatar?.objectUrl);
      mediaCache.set(avatarKey, {
        hasMedia: false,
        updatedAt: profile.avatarUpdatedAt ?? null,
        objectUrl: null,
      });
    } else if (profile.hasAvatar === true) {
      const versionChanged =
        profile.avatarUpdatedAt && prevAvatar?.updatedAt !== profile.avatarUpdatedAt;
      if (versionChanged) {
        revokeObjectUrlSafe(prevAvatar?.objectUrl);
      }
      mediaCache.set(avatarKey, {
        hasMedia: true,
        updatedAt: profile.avatarUpdatedAt ?? null,
        objectUrl: versionChanged ? null : prevAvatar?.objectUrl ?? null,
      });
    }

    const bannerKey = cacheKeyFor(profile.id, 'banner');
    const prevBanner = mediaCache.get(bannerKey);
    if (profile.hasBanner === false) {
      revokeObjectUrlSafe(prevBanner?.objectUrl);
      mediaCache.set(bannerKey, {
        hasMedia: false,
        updatedAt: profile.bannerUpdatedAt ?? null,
        objectUrl: null,
        bannerPosition: '50% 50%',
      });
    } else if (profile.hasBanner === true) {
      const versionChanged =
        profile.bannerUpdatedAt && prevBanner?.updatedAt !== profile.bannerUpdatedAt;
      if (versionChanged) {
        revokeObjectUrlSafe(prevBanner?.objectUrl);
      }
      mediaCache.set(bannerKey, {
        hasMedia: true,
        updatedAt: profile.bannerUpdatedAt ?? null,
        objectUrl: versionChanged ? null : prevBanner?.objectUrl ?? null,
        bannerPosition: profile.bannerPosition ?? prevBanner?.bannerPosition ?? '50% 50%',
      });
    }

    emitMediaChange(profile.id, 'avatar');
    emitMediaChange(profile.id, 'banner');
  },

  async fetchMyProfile(): Promise<AuthUser | null> {
    const client = getSingleSupabaseClient();
    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) return null;
    const { data: ctxData, error } = await client.rpc('get_my_context');
    if (error || !ctxData || typeof ctxData !== 'object') return null;
    const raw = ctxData as Record<string, unknown>;
    if (!raw.user_id && !raw.id) return null;
    const user = mapSupabaseContextToAuthUser(raw);
    this.syncProfileSummary(user);
    return user;
  },

  async upload(
    kind: ProfileMediaKind,
    blob: Blob,
    crop?: CropMetadata,
    actorOverride?: AuthUser | null
  ): Promise<{ url: string; quotaExceeded: boolean; objectPosition: string }> {
    if (!actorOverride || !canOwnerEditProfileMedia(actorOverride)) {
      throw new Error('Only an active signed-in account owner can modify profile media.');
    }

    const client = getSingleSupabaseClient();
    const ownerUuid = resolveRemoteUserId(actorOverride.id, actorOverride);
    if (!ownerUuid || /^\d+$/.test(ownerUuid)) {
      throw new Error('Unable to resolve authenticated user profile id.');
    }

    const objectPosition = crop?.objectPosition ?? '50% 50%';
    const path = storagePathFor(ownerUuid, kind);
    const contentType = blob.type || 'image/webp';
    const limits = PROFILE_MEDIA_LIMITS[kind];

    const { error: uploadErr } = await client.storage
      .from(PROFILE_MEDIA_BUCKET)
      .upload(path, blob, {
        contentType,
        upsert: true,
      });

    if (uploadErr) {
      throw mapPostgresError(uploadErr, `Unable to upload profile ${kind} to storage.`);
    }

    const nowIso = new Date().toISOString();
    const profileUpdate =
      kind === 'avatar'
        ? {
            avatar_path: path,
            has_avatar: true,
            avatar_updated_at: nowIso,
            updated_at: nowIso,
          }
        : {
            banner_path: path,
            has_banner: true,
            banner_updated_at: nowIso,
            banner_position: objectPosition,
            updated_at: nowIso,
          };

    const { data: profRows, error: profErr } = await client
      .from('profiles')
      .update(profileUpdate)
      .eq('id', ownerUuid)
      .select();

    if (profErr) {
      throw mapPostgresError(profErr, `Unable to update profile ${kind} status.`);
    }
    if (!profRows || profRows.length === 0) {
      throw new Error('You do not have access to this, or the record no longer exists');
    }

    const objectUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(blob)
        : '';

    const key = cacheKeyFor(actorOverride.id, kind);
    const prev = mediaCache.get(key);
    if (prev?.objectUrl && prev.objectUrl !== objectUrl) {
      revokeObjectUrlSafe(prev.objectUrl);
    }
    mediaCache.set(key, {
      hasMedia: true,
      updatedAt: nowIso,
      objectUrl: objectUrl || null,
      bannerPosition: kind === 'banner' ? objectPosition : prev?.bannerPosition,
    });

    await auditService.log({
      actor: actorOverride,
      action: kind === 'avatar' ? 'PROFILE_PICTURE_UPDATED' : 'PROFILE_BANNER_UPDATED',
      entity: 'profiles',
      recordId: ownerUuid,
      targetUserId: actorOverride.id,
      after: { hasMedia: true, kind, storagePath: path },
      remarks: `${actorOverride.fullName} updated their profile ${kind}.`,
    });

    emitMediaChange(actorOverride.id, kind);
    return { url: objectUrl, quotaExceeded: false, objectPosition };
  },

  async remove(
    kind: ProfileMediaKind,
    actorOverride?: AuthUser | null
  ): Promise<void> {
    if (!actorOverride || !canOwnerEditProfileMedia(actorOverride)) {
      throw new Error('Only an active signed-in account owner can modify profile media.');
    }

    const client = getSingleSupabaseClient();
    const ownerUuid = resolveRemoteUserId(actorOverride.id, actorOverride);
    if (!ownerUuid || /^\d+$/.test(ownerUuid)) {
      throw new Error('Unable to resolve authenticated user profile id.');
    }

    const path = storagePathFor(ownerUuid, kind);
    const { error: rmStorageErr } = await client.storage
      .from(PROFILE_MEDIA_BUCKET)
      .remove([path]);
    if (rmStorageErr) {
      throw mapPostgresError(rmStorageErr, `Unable to remove profile ${kind} from storage.`);
    }

    const nowIso = new Date().toISOString();
    const profileUpdate =
      kind === 'avatar'
        ? {
            avatar_path: null,
            has_avatar: false,
            avatar_updated_at: nowIso,
            updated_at: nowIso,
          }
        : {
            banner_path: null,
            has_banner: false,
            banner_updated_at: nowIso,
            banner_position: '50% 50%',
            updated_at: nowIso,
          };

    const { data: profRows, error: profErr } = await client
      .from('profiles')
      .update(profileUpdate)
      .eq('id', ownerUuid)
      .select();

    if (profErr) {
      throw mapPostgresError(profErr, `Unable to update profile ${kind} status.`);
    }
    if (!profRows || profRows.length === 0) {
      throw new Error('You do not have access to this, or the record no longer exists');
    }

    const key = cacheKeyFor(actorOverride.id, kind);
    const prev = mediaCache.get(key);
    revokeObjectUrlSafe(prev?.objectUrl);
    mediaCache.set(key, {
      hasMedia: false,
      updatedAt: nowIso,
      objectUrl: null,
      bannerPosition: kind === 'banner' ? '50% 50%' : undefined,
    });

    await auditService.log({
      actor: actorOverride,
      action: kind === 'avatar' ? 'PROFILE_PICTURE_REMOVED' : 'PROFILE_BANNER_REMOVED',
      entity: 'profiles',
      recordId: ownerUuid,
      targetUserId: actorOverride.id,
      after: { hasMedia: false, kind },
      remarks: `${actorOverride.fullName} removed their profile ${kind}.`,
    });

    emitMediaChange(actorOverride.id, kind);
  },

  clearMemoryCache(): void {
    for (const entry of mediaCache.values()) {
      revokeObjectUrlSafe(entry.objectUrl);
    }
    mediaCache.clear();
    pendingLoads.clear();
    actorNameToUserId.clear();
  },
};
