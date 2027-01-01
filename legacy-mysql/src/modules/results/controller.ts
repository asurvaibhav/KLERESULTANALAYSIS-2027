import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { resultsQuerySchema } from './schema.js';
import { resultsService } from './service.js';

export const resultsController = {
  async getAnalytics(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = resultsQuerySchema.parse(req.query);
      sendSuccess(res, await resultsService.getAnalytics(parsed, req.principal!));
    } catch (err) {
      next(err);
    }
  },
};
