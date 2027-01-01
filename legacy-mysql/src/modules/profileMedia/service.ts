import { z } from 'zod';
import { env } from '../../config/env.js';
import { writeAuditLog, type AuditRecordInput } from '../../middleware/audit.js';
import {
  getAllowedCourseIds,
  getUserCourseIdsDb,
  type FreshPrincipal,
} from '../../middleware/courseScope.js';
import { logger } from '../../utils/logger.js';
import { AppError } from '../../utils/response.js';
import { processProfileImage } from './imageProcessor.js';
import {
  profileMediaRepository,
  type DbMediaKind,
  type ProfileMediaRepository,
} from './repository.js';
import {
  buildProfileStorageKey,
  defaultStorageDriver,
  type MediaKind,
  type StorageDriver,
} from './storage.js';

const cropPayloadSchema = z
  .object({
    croppedAreaPixels: z
      .object({
        x: z.number().finite().min(0).max(20_000),
        y: z.number().finite().min(0).max(20_000),
        width: z.number().finite().positive().max(20_000),
        height: z.number().finite().positive().max(20_000),
      })
      .optional(),
    objectPosition: z
      .string()
      .trim()
      .max(40)
      .regex(/^\d{1,3}(\.\d+)?%\s+\d{1,3}(\.\d+)?%$/)
      .optional(),
    zoom: z.number().finite().min(1).max(10).optional(),
  })
  .strict();

export type ValidatedCrop = z.infer<typeof cropPayloadSchema>;

export function parseCropPayload(rawCrop: unknown): ValidatedCrop | null {
  if (rawCrop === undefined || rawCrop === null || rawCrop === '') {
    return null;
  }
  let candidate: unknown = rawCrop;
  if (typeof rawCrop === 'string') {
    try {
      candidate = JSON.parse(rawCrop);
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid crop metadata.');
    }
  }
  const parsed = cropPayloadSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid crop metadata.');
  }
  return parsed.data;
}

function toDbKind(kind: MediaKind): DbMediaKind {
  return kind === 'avatar' ? 'AVATAR' : 'BANNER';
}

function toIsoString(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function assertActiveOwner(principal: FreshPrincipal | undefined): FreshPrincipal {
  if (!principal) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
  }
  if (principal.accountStatus !== 'active') {
    throw new AppError(
      403,
      'ACCOUNT_INACTIVE',
      'Only active accounts can modify profile media.'
    );
  }
  if (principal.mustChangePassword) {
    throw new AppError(
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'Complete your initial password setup before updating profile media.'
    );
  }
  return principal;
}

function resolveAuditCourseId(principal: FreshPrincipal): number | null {
  if (principal.roles.includes('SUPER_ADMIN')) {
    return null;
  }
  return principal.resolvedCourseIds?.[0] ?? null;
}

export interface ProfileMediaDeps {
  repo: ProfileMediaRepository;
  storage: StorageDriver;
  writeAudit: (entry: AuditRecordInput) => Promise<void>;
  getUserCourseIds: (targetUserId: number) => Promise<number[]>;
  getMaxBytes: (kind: MediaKind) => number;
}

export function createProfileMediaService(deps: ProfileMediaDeps) {
  async function assertViewerCanSeeTarget(
    viewer: FreshPrincipal,
    targetUserId: number
  ): Promise<void> {
    if (viewer.userId === targetUserId) {
      return;
    }
    const targetUser = await deps.repo.findUserProfileById(targetUserId);
    if (!targetUser) {
      throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
    }
    if (viewer.roles.includes('SUPER_ADMIN')) {
      return;
    }
    if (
      targetUser.roles.includes('SUPER_ADMIN') ||
      (targetUser.roles.includes('COLLEGE_ADMIN') && targetUser.id !== viewer.userId)
    ) {
      throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
    }
    const allowed = getAllowedCourseIds(viewer);
    if (allowed === 'ALL') {
      return;
    }
    if (allowed.length === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
    }
    const targetCourses = await deps.getUserCourseIds(targetUserId);
    if (!targetCourses.some((cid) => allowed.includes(cid))) {
      throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
    }
  }

  return {
    async getMyProfile(principal: FreshPrincipal) {
      const profile = await deps.repo.findUserProfileById(principal.userId);
      if (!profile) {
        throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found.');
      }
      const mediaSummary = await deps.repo.findMediaSummary(principal.userId);
      const avatar = mediaSummary.find((m) => m.kind === 'AVATAR');
      const banner = mediaSummary.find((m) => m.kind === 'BANNER');

      const avatarUpdatedAt = toIsoString(avatar?.updated_at);
      const bannerUpdatedAt = toIsoString(banner?.updated_at);
      const bannerPosition =
        typeof banner?.crop_json?.objectPosition === 'string'
          ? banner.crop_json.objectPosition
          : '50% 50%';

      let updatedAt: string | null = null;
      if (avatarUpdatedAt && bannerUpdatedAt) {
        updatedAt = avatarUpdatedAt > bannerUpdatedAt ? avatarUpdatedAt : bannerUpdatedAt;
      } else {
        updatedAt = avatarUpdatedAt ?? bannerUpdatedAt;
      }

      return {
        ...profile,
        roles: principal.roles,
        permissions: principal.permissions,
        hasAvatar: Boolean(avatar),
        hasBanner: Boolean(banner),
        avatarUpdatedAt,
        bannerUpdatedAt,
        bannerPosition,
        updatedAt,
      };
    },

    async uploadMeMedia(params: {
      principal: FreshPrincipal | undefined;
      kind: MediaKind;
      fileBuffer: Buffer;
      rawCrop?: unknown;
    }) {
      const owner = assertActiveOwner(params.principal);
      const crop = parseCropPayload(params.rawCrop);
      const maxBytes = deps.getMaxBytes(params.kind);

      const processed = await processProfileImage(
        params.fileBuffer,
        params.kind,
        maxBytes
      );

      const dbKind = toDbKind(params.kind);
      const existing = await deps.repo.findMedia(owner.userId, dbKind);
      const storageKey = buildProfileStorageKey(
        owner.userId,
        params.kind,
        processed.contentHash
      );

      await deps.storage.putObject(storageKey, processed.buffer);

      let saved;
      try {
        saved = await deps.repo.upsertMedia({
          userId: owner.userId,
          kind: dbKind,
          storageKey,
          mimeType: processed.mimeType,
          width: processed.width,
          height: processed.height,
          byteSize: processed.byteSize,
          contentHash: processed.contentHash,
          cropJson: crop ? (crop as Record<string, unknown>) : null,
        });
      } catch (err) {
        if (existing?.storage_key !== storageKey) {
          await deps.storage.deleteObject(storageKey).catch(() => undefined);
        }
        throw err;
      }

      if (existing && existing.storage_key !== storageKey) {
        await deps.storage.deleteObject(existing.storage_key).catch(() => undefined);
      }

      const actionCode =
        params.kind === 'avatar' ? 'PROFILE_PICTURE_UPDATED' : 'PROFILE_BANNER_UPDATED';

      await deps.writeAudit({
        actorUserId: owner.userId,
        actorName: owner.fullName,
        actorRole: owner.roles[0] ?? 'FACULTY',
        actionCode,
        entityName: 'users',
        entityRecordId: `USR-${owner.userId}`,
        courseId: resolveAuditCourseId(owner),
        oldValueSnapshot: { hadMedia: Boolean(existing), kind: params.kind },
        newValueSnapshot: {
          hasMedia: true,
          kind: params.kind,
          mimeType: processed.mimeType,
          width: processed.width,
          height: processed.height,
          byteSize: processed.byteSize,
        },
        source: 'API',
        remarks:
          params.kind === 'avatar'
            ? `${owner.fullName} updated their profile picture.`
            : `${owner.fullName} updated their profile banner.`,
      });

      logger.info(
        {
          userId: owner.userId,
          kind: params.kind,
          byteSize: processed.byteSize,
          result: 'updated',
        },
        'Profile media updated'
      );

      const updatedAt = toIsoString(saved.updated_at);
      const objectPosition =
        typeof crop?.objectPosition === 'string' ? crop.objectPosition : '50% 50%';

      return {
        kind: params.kind,
        mimeType: saved.mime_type,
        width: saved.width,
        height: saved.height,
        byteSize: saved.byte_size,
        contentHash: saved.content_hash,
        objectPosition,
        updatedAt,
      };
    },

    async removeMeMedia(params: {
      principal: FreshPrincipal | undefined;
      kind: MediaKind;
    }) {
      const owner = assertActiveOwner(params.principal);
      const dbKind = toDbKind(params.kind);
      const existing = await deps.repo.findMedia(owner.userId, dbKind);

      if (existing) {
        await deps.repo.deleteMedia(owner.userId, dbKind);
        await deps.storage.deleteObject(existing.storage_key);
      }

      const actionCode =
        params.kind === 'avatar' ? 'PROFILE_PICTURE_REMOVED' : 'PROFILE_BANNER_REMOVED';

      await deps.writeAudit({
        actorUserId: owner.userId,
        actorName: owner.fullName,
        actorRole: owner.roles[0] ?? 'FACULTY',
        actionCode,
        entityName: 'users',
        entityRecordId: `USR-${owner.userId}`,
        courseId: resolveAuditCourseId(owner),
        oldValueSnapshot: { hadMedia: Boolean(existing), kind: params.kind },
        newValueSnapshot: { hasMedia: false, kind: params.kind },
        source: 'API',
        remarks:
          params.kind === 'avatar'
            ? `${owner.fullName} removed their profile picture.`
            : `${owner.fullName} removed their profile banner.`,
      });

      logger.info(
        {
          userId: owner.userId,
          kind: params.kind,
          byteSize: existing?.byte_size ?? 0,
          result: existing ? 'removed' : 'noop',
        },
        'Profile media removed'
      );

      return { removed: Boolean(existing), kind: params.kind };
    },

    async getMediaForViewer(params: {
      viewer: FreshPrincipal | undefined;
      targetUserId: number;
      kind: MediaKind;
    }) {
      if (!params.viewer) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
      }
      if (!Number.isSafeInteger(params.targetUserId) || params.targetUserId <= 0) {
        throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
      }

      await assertViewerCanSeeTarget(params.viewer, params.targetUserId);

      const record = await deps.repo.findMedia(
        params.targetUserId,
        toDbKind(params.kind)
      );
      if (!record) {
        throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
      }

      const buffer = await deps.storage.readObject(record.storage_key);
      if (!buffer) {
        throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
      }

      return {
        buffer,
        mimeType: record.mime_type,
        contentHash: record.content_hash,
        updatedAt: toIsoString(record.updated_at),
      };
    },
  };
}

export const profileMediaService = createProfileMediaService({
  repo: profileMediaRepository,
  storage: defaultStorageDriver,
  writeAudit: writeAuditLog,
  getUserCourseIds: (userId) => getUserCourseIdsDb(userId),
  getMaxBytes: (kind) =>
    kind === 'avatar'
      ? Number(process.env.MAX_AVATAR_BYTES || env.media.maxAvatarBytes)
      : Number(process.env.MAX_BANNER_BYTES || env.media.maxBannerBytes),
});
