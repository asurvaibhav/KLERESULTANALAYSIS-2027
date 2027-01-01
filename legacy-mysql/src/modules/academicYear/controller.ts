import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { academicYearService } from './service.js';

export const academicYearController = {
  async listYears(_req: Request, res: Response, next: NextFunction) {
    try {
      sendSuccess(res, await academicYearService.listYears());
    } catch (err) {
      next(err);
    }
  },
  async listOfferings(req: Request, res: Response, next: NextFunction) {
    try {
      const yearId = Number(req.query.academicYearId ?? 1);
      sendSuccess(res, await academicYearService.listOfferings(yearId, req.principal!));
    } catch (err) {
      next(err);
    }
  },
  async createCurrentYear(req: Request, res: Response, next: NextFunction) {
    try {
      const { startDate } = req.body as { startDate: string };
      const created = await academicYearService.createCurrentYear(startDate);
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },
};
