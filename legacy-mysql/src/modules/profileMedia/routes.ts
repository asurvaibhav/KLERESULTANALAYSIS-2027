import { Router, type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/auth.js';
import { profileMediaController } from './controller.js';
import type { MediaKind } from './storage.js';

function createMemoryUploadMiddleware(kind: MediaKind): RequestHandler {
  return (req, res, next) => {
    const maxBytes =
      kind === 'avatar'
        ? Number(process.env.MAX_AVATAR_BYTES || env.media.maxAvatarBytes)
        : Number(process.env.MAX_BANNER_BYTES || env.media.maxBannerBytes);

    const uploader = multer({
      storage: multer.memoryStorage(),
      limits: {
        fileSize: maxBytes,
        files: 1,
        fields: 5,
      },
    }).single('file');

    uploader(req, res, next);
  };
}

export function createProfileMediaRouter(
  controller = profileMediaController,
  authMiddleware: RequestHandler = authenticate
): Router {
  const router = Router();

  const mediaUploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `profile-media:${req.principal?.userId ?? req.ip ?? 'anon'}`,
    message: {
      success: false,
      data: null,
      error: {
        code: 'RATE_LIMITED',
        message: 'Profile media upload limit reached (10 per hour). Please try again later.',
      },
    },
  });

  router.use(authMiddleware);

  router.get('/me/profile', controller.getMyProfile);

  router.put(
    '/me/avatar',
    mediaUploadLimiter,
    createMemoryUploadMiddleware('avatar'),
    controller.uploadAvatar
  );
  router.put(
    '/me/banner',
    mediaUploadLimiter,
    createMemoryUploadMiddleware('banner'),
    controller.uploadBanner
  );

  router.delete('/me/avatar', controller.removeAvatar);
  router.delete('/me/banner', controller.removeBanner);

  router.get('/:id/avatar', controller.getAvatar);
  router.get('/:id/banner', controller.getBanner);

  return router;
}

export const profileMediaRouter = createProfileMediaRouter();
