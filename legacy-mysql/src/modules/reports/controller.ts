import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { reportsService } from './service.js';

export const reportsController = {
  async getStudent(req: Request, res: Response, next: NextFunction) {
    try {
      const studentId = Number(req.params.studentId ?? 0);
      sendSuccess(res, await reportsService.getStudentReport(studentId, req.principal!));
    } catch (err) {
      next(err);
    }
  },
  async recordExport(_req: Request, res: Response) {
    sendSuccess(res, { recorded: true }, 201);
  },
};
