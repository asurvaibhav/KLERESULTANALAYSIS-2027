import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { auditService } from './service.js';

export const auditController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const parsedCourseId = Number(req.query.courseId);
      const filters = {
        actionCode: typeof req.query.actionCode === 'string' ? req.query.actionCode : undefined,
        entityName: typeof req.query.entityName === 'string' ? req.query.entityName : undefined,
        courseId: Number.isFinite(parsedCourseId) && parsedCourseId > 0 ? parsedCourseId : undefined,
        fromDate: typeof req.query.fromDate === 'string' ? req.query.fromDate : undefined,
        toDate: typeof req.query.toDate === 'string' ? req.query.toDate : undefined,
      };
      sendSuccess(res, await auditService.list(filters, req.principal!));
    } catch (err) {
      next(err);
    }
  },
};
