import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import type { ResendCredentialsInput, UpsertUserInput } from './schema.js';
import { usersService } from './service.js';

export const usersController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      sendSuccess(res, await usersService.list(req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as UpsertUserInput;
      const result = await usersService.create(body, req.principal!);
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.id);
      const body = req.body as UpsertUserInput;
      const result = await usersService.update(userId, body, req.principal!);
      req.auditCourseId = result.auditCourseId;
      sendSuccess(res, {
        user: result.user,
        deliveries: result.deliveries,
        canRevealOnce: result.canRevealOnce,
      });
    } catch (err) {
      next(err);
    }
  },

  async revealCredentials(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.id);
      sendSuccess(res, await usersService.revealCredentials(userId, req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async resendCredentials(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.id);
      const body = (req.body ?? {}) as ResendCredentialsInput;
      sendSuccess(res, await usersService.resendCredentials(userId, body, req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async toggleStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.id);
      const { status } = req.body as { status: 'invited' | 'active' | 'inactive' | 'locked' };
      const result = await usersService.toggleStatus(userId, status, req.principal!);
      req.auditCourseId = result.auditCourseId;
      sendSuccess(res, result.user);
    } catch (err) {
      next(err);
    }
  },

  async unlock(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.id);
      const ipAddress = req.ip ?? null;
      const userAgent =
        typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;
      const result = await usersService.unlock(userId, req.principal!, { ipAddress, userAgent });
      req.auditCourseId = result.auditCourseId;
      sendSuccess(res, result.user);
    } catch (err) {
      next(err);
    }
  },

  async getLoginEvents(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = Number(req.params.id);
      sendSuccess(res, await usersService.getLoginEvents(userId, req.principal!));
    } catch (err) {
      next(err);
    }
  },
};
