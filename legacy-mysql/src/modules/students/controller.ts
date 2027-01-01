import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { studentsService } from './service.js';

export const studentsController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const yearId = Number(req.query.academicYearId ?? 1);
      sendSuccess(res, await studentsService.list(yearId, req.principal!));
    } catch (err) {
      next(err);
    }
  },
  async save(req: Request, res: Response, next: NextFunction) {
    try {
      const courseId = Number(req.body?.courseId ?? 0);
      req.auditCourseId = courseId || null;
      await studentsService.save(courseId, req.principal!);
    } catch (err) {
      next(err);
    }
  },
};
