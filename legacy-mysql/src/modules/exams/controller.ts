import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { examsService } from './service.js';
import type {
  SaveAssessmentConfigInput,
  SaveAssessmentConfigsBatchInput,
  UpdateExamStatusInput,
  UpsertExamInput,
} from './schema.js';

export const examsController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const yearId = Number(req.query.academicYearId ?? 1);
      sendSuccess(res, await examsService.list(yearId, req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async saveExam(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id ? Number(req.params.id) : undefined;
      const body = req.body as UpsertExamInput;
      const status = id || body.id ? 200 : 201;
      const saved = await examsService.saveExam(body, id, req.principal!);
      req.auditCourseId = saved?.courseId ?? body.courseId;
      sendSuccess(res, saved, status);
    } catch (err) {
      next(err);
    }
  },

  async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const examId = Number(req.params.id);
      const { status } = req.body as UpdateExamStatusInput;
      const updated = await examsService.updateStatus(examId, status, req.principal!);
      req.auditCourseId = updated?.courseId ?? null;
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },

  async getMarksLockStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const examId = Number(req.params.id);
      sendSuccess(res, await examsService.getMarksLockStatus(examId, req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async listConfigs(req: Request, res: Response, next: NextFunction) {
    try {
      const yearId = Number(req.query.academicYearId ?? 1);
      sendSuccess(res, await examsService.listConfigs(yearId, req.principal!));
    } catch (err) {
      next(err);
    }
  },

  async saveConfig(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id ? Number(req.params.id) : undefined;
      const body = req.body as SaveAssessmentConfigInput;
      const status = id || body.id ? 200 : 201;
      const result = await examsService.saveConfig(body, id, req.principal!);
      req.auditCourseId = result.courseId;
      sendSuccess(res, result.config, status);
    } catch (err) {
      next(err);
    }
  },

  async saveConfigsBatch(req: Request, res: Response, next: NextFunction) {
    try {
      const examId = Number(req.params.id);
      const body = req.body as SaveAssessmentConfigsBatchInput;
      const result = await examsService.saveConfigsBatch(examId, body, req.principal!);
      req.auditCourseId = result.courseId;
      sendSuccess(res, result.configs);
    } catch (err) {
      next(err);
    }
  },
};
