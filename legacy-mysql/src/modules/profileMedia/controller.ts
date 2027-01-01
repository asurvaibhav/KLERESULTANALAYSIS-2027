import type { NextFunction, Request, Response } from 'express';
import { AppError, sendSuccess } from '../../utils/response.js';
import { profileMediaService } from './service.js';
import type { MediaKind } from './storage.js';

export function createProfileMediaController(service = profileMediaService) {
  function handleUpload(kind: MediaKind) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!req.file || !req.file.buffer) {
          throw new AppError(400, 'INVALID_IMAGE', 'Image file is required.');
        }
        const result = await service.uploadMeMedia({
          principal: req.principal,
          kind,
          fileBuffer: req.file.buffer,
          rawCrop: (req.body as { crop?: unknown } | undefined)?.crop,
        });
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    };
  }

  function handleRemove(kind: MediaKind) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await service.removeMeMedia({
          principal: req.principal,
          kind,
        });
        sendSuccess(res, result);
      } catch (err) {
        next(err);
      }
    };
  }

  function handleGetMedia(kind: MediaKind) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawId = req.params.id;
        if (!/^\d+$/.test(rawId)) {
          throw new AppError(404, 'NOT_FOUND', 'Profile media not found.');
        }
        const targetUserId = Number(rawId);
        const media = await service.getMediaForViewer({
          viewer: req.principal,
          targetUserId,
          kind,
        });

        const etag = `"${media.contentHash}"`;
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('ETag', etag);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', 'inline; filename="profile.webp"');

        const ifNoneMatch = req.headers['if-none-match'];
        if (typeof ifNoneMatch === 'string' && ifNoneMatch.trim() === etag) {
          res.status(304).end();
          return;
        }

        res.setHeader('Content-Type', 'image/webp');
        res.status(200).send(media.buffer);
      } catch (err) {
        next(err);
      }
    };
  }

  return {
    async getMyProfile(req: Request, res: Response, next: NextFunction) {
      try {
        const profile = await service.getMyProfile(req.principal!);
        sendSuccess(res, profile);
      } catch (err) {
        next(err);
      }
    },
    uploadAvatar: handleUpload('avatar'),
    uploadBanner: handleUpload('banner'),
    removeAvatar: handleRemove('avatar'),
    removeBanner: handleRemove('banner'),
    getAvatar: handleGetMedia('avatar'),
    getBanner: handleGetMedia('banner'),
  };
}

export const profileMediaController = createProfileMediaController();
