import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import {
  listCommunicationLogsSchema,
  type TestEmailInput,
  type TestSmsInput,
  type UpdateSecuritySettingsInput,
} from './schema.js';
import { communicationsService } from './service.js';

export const communicationsController = {
  async getSettings(req: Request, res: Response, next: NextFunction) {
    try {
      const collegeId = req.principal?.collegeId ?? 1;
      sendSuccess(res, await communicationsService.getSettings(collegeId));
    } catch (err) {
      next(err);
    }
  },

  async sendTestEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as TestEmailInput;
      const result = await communicationsService.sendTestEmail({
        collegeId: req.principal?.collegeId ?? 1,
        actorUserId: req.principal!.userId,
        actorName: req.principal!.fullName,
        to: body.to,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async sendTestSms(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as TestSmsInput;
      const result = await communicationsService.sendTestSms({
        collegeId: req.principal?.collegeId ?? 1,
        actorUserId: req.principal!.userId,
        actorName: req.principal!.fullName,
        to: body.to,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async listLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const query = listCommunicationLogsSchema.parse(req.query);
      const result = await communicationsService.listLogs({
        principal: req.principal!,
        query,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async retryLog(req: Request, res: Response, next: NextFunction) {
    try {
      const logId = Number(req.params.id);
      const result = await communicationsService.retryLog(logId, req.principal!);
      req.auditCourseId = req.principal?.resolvedCourseIds?.[0] ?? null;
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },

  async updateSecuritySettings(req: Request, res: Response, next: NextFunction) {
    try {
      const body = req.body as UpdateSecuritySettingsInput;
      const result = await communicationsService.updateSecuritySettings({
        collegeId: req.principal?.collegeId ?? 1,
        requireLoginOtp: body.requireLoginOtp,
        updatedBy: req.principal!.userId,
      });
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
};
