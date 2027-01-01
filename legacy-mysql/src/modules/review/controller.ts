import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { reviewService } from './service.js';

export const reviewController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const yearId = Number(req.query.academicYearId ?? 1);
      sendSuccess(res, await reviewService.list(yearId, req.principal!));
    } catch (err) {
      next(err);
    }
  },
  async decide(req: Request, res: Response, next: NextFunction) {
    try {
      const submissionId = Number(req.params.id ?? 0);
      const courseId = await reviewService.decide(submissionId, req.principal!);
      req.auditCourseId = courseId;
    } catch (err) {
      next(err);
    }
  },
};
