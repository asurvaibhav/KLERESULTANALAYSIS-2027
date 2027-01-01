import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import type { SaveAllocationInput } from './schema.js';
import { allocationsService } from './service.js';

export const allocationsController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const yearId = Number(req.query.academicYearId ?? 1);
      sendSuccess(res, await allocationsService.list(yearId, req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async save(req: Request, res: Response, next: NextFunction) {
    try {
      const idParam = req.params.id ? Number(req.params.id) : undefined;
      const result = await allocationsService.save(
        req.body as SaveAllocationInput,
        Number.isFinite(idParam) ? idParam : undefined,
        req.principal!
      );
      req.auditCourseId = result?.courseId ?? null;
      sendSuccess(res, result, idParam ? 200 : 201);
    } catch (err) {
      next(err);
    }
  },

  async toggleStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const result = await allocationsService.toggleStatus(id, req.principal!);
      req.auditCourseId = result?.courseId ?? null;
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async end(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const result = await allocationsService.end(id, req.principal!);
      req.auditCourseId = result?.courseId ?? null;
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
};
