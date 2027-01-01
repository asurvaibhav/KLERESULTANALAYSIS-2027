import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { mastersService } from './service.js';

export const mastersController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const bundle = await mastersService.list(req.principal!);
      sendSuccess(res, bundle);
    } catch (err) {
      next(err);
    }
  },
  async saveCourse(_req: Request, res: Response, next: NextFunction) {
    try {
      await mastersService.saveCourse();
    } catch (err) {
      next(err);
    }
  },
  async saveExamType(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id ? Number(req.params.id) : undefined;
      const saved = await mastersService.saveExamType(id, req.body);
      sendSuccess(res, saved, id ? 200 : 201);
    } catch (err) {
      next(err);
    }
  },
};
