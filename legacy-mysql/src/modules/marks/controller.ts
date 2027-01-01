import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { marksService } from './service.js';

export const marksController = {
  async getGrid(req: Request, res: Response, next: NextFunction) {
    try {
      const offeringId = Number(req.query.offeringId ?? 0);
      const examId = Number(req.query.examId ?? 0);
      sendSuccess(res, await marksService.getGrid(offeringId, examId, req.principal!));
    } catch (err) {
      next(err);
    }
  },
  async saveDraft(req: Request, res: Response, next: NextFunction) {
    try {
      const offeringId = Number(req.body?.offeringId ?? 0);
      const examId = Number(req.body?.examId ?? 0);
      const courseId = await marksService.saveDraft(offeringId, examId, req.principal!);
      req.auditCourseId = courseId;
    } catch (err) {
      next(err);
    }
  },
  async submitBatch(req: Request, res: Response, next: NextFunction) {
    try {
      const offeringId = Number(req.body?.offeringId ?? 0);
      const examId = Number(req.body?.examId ?? 0);
      const courseId = await marksService.submitBatch(offeringId, examId, req.principal!);
      req.auditCourseId = courseId;
    } catch (err) {
      next(err);
    }
  },
};
