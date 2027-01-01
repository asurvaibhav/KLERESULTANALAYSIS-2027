import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { sendSuccess } from '../../utils/response.js';
import { authService, type RequestMeta } from './service.js';

export const REFRESH_COOKIE_NAME = 'kle_refresh_token';

function extractMeta(req: Request): RequestMeta {
  const forwarded = req.headers['x-forwarded-for'];
  const ipRaw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
    ? forwarded.split(',')[0].trim()
    : req.ip ?? req.socket?.remoteAddress ?? null;
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;
  return { ipAddress: ipRaw, userAgent: ua };
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'strict',
    path: '/api/v1/auth',
    maxAge: env.jwt.refreshTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'strict',
    path: '/api/v1/auth',
  });
}

export const authController = {
  async signup(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.signup(req.body, extractMeta(req));
      if (result.refreshToken) {
        setRefreshCookie(res, result.refreshToken);
      }
      sendSuccess(
        res,
        {
          status: result.status,
          accessToken: result.accessToken,
          user: result.user,
        },
        201
      );
    } catch (err) {
      next(err);
    }
  },

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier, password } = req.body as {
        identifier: string;
        password: string;
      };
      const result = await authService.login(identifier, password, extractMeta(req));
      if (result.status === 'OK') {
        setRefreshCookie(res, result.refreshToken);
        sendSuccess(res, {
          status: result.status,
          accessToken: result.accessToken,
          user: result.user,
        });
        return;
      }
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async verifyLoginOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { challengeId, code } = req.body as { challengeId: number; code: string };
      const result = await authService.verifyLoginOtp(challengeId, code, extractMeta(req));
      setRefreshCookie(res, result.refreshToken);
      sendSuccess(res, {
        status: result.status,
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },

  async resendOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { challengeId } = req.body as { challengeId: number };
      sendSuccess(res, await authService.resendOtp(challengeId, extractMeta(req)));
    } catch (err) {
      next(err);
    }
  },

  async activateRequestOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { mobile } = req.body as { mobile: string };
      sendSuccess(res, await authService.activateRequestOtp(mobile, extractMeta(req)));
    } catch (err) {
      next(err);
    }
  },

  async activateVerifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { challengeId, otp } = req.body as { challengeId: number; otp: string };
      sendSuccess(res, await authService.activateVerifyOtp(challengeId, otp, extractMeta(req)));
    } catch (err) {
      next(err);
    }
  },

  async activateComplete(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.activateComplete(req.body, extractMeta(req));
      setRefreshCookie(res, result.refreshToken);
      sendSuccess(res, {
        status: result.status,
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },

  async activate(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await authService.activateComplete(req.body, extractMeta(req));
      setRefreshCookie(res, result.refreshToken);
      sendSuccess(res, {
        status: result.status,
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },

  async setPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { changePasswordToken, currentPassword, newPassword } = req.body as {
        changePasswordToken?: string;
        currentPassword?: string;
        newPassword: string;
      };
      const result = await authService.setPassword(
        {
          authenticatedUserId: req.principal?.userId,
          changePasswordToken,
          currentPassword,
          newPassword,
        },
        extractMeta(req)
      );
      setRefreshCookie(res, result.refreshToken);
      sendSuccess(res, {
        status: result.status,
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      next(err);
    }
  },

  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier, channel } = req.body as {
        identifier: string;
        channel: 'EMAIL' | 'SMS';
      };
      const result = await authService.forgotPassword(identifier, channel, extractMeta(req));
      sendSuccess(res, result, 202);
    } catch (err) {
      next(err);
    }
  },

  async verifyForgotPasswordOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { challengeId, code } = req.body as { challengeId: number; code: string };
      sendSuccess(
        res,
        await authService.verifyForgotPasswordOtp(challengeId, code, extractMeta(req))
      );
    } catch (err) {
      next(err);
    }
  },

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { resetToken, newPassword } = req.body as {
        resetToken: string;
        newPassword: string;
      };
      clearRefreshCookie(res);
      sendSuccess(res, await authService.resetPassword(resetToken, newPassword, extractMeta(req)));
    } catch (err) {
      next(err);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const cookieToken =
        (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) ??
        (req.body?.refreshToken as string | undefined);
      const result = await authService.refresh(cookieToken, extractMeta(req));
      setRefreshCookie(res, result.refreshToken);
      sendSuccess(res, { accessToken: result.accessToken });
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      const result = await authService.logout(req.principal?.userId, cookieToken, extractMeta(req));
      clearRefreshCookie(res);
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
};
