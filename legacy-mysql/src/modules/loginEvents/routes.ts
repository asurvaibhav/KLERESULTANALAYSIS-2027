import { Router } from 'express';
import { z } from 'zod';
import { writeAuditLog } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { getManagedUserIdsDb } from '../../middleware/courseScope.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { sendSuccess } from '../../utils/response.js';
import { loginEventsRepository, type LoginEventType, type LoginMethod } from './repository.js';

const querySchema = z.object({
  search: z.string().trim().optional(),
  userId: z.coerce.number().int().positive().optional(),
  outcome: z.enum(['ALL', 'SUCCESS', 'FAILURE']).optional(),
  method: z.enum(['PASSWORD', 'ACTIVATION_CODE', 'OTP_EMAIL', 'OTP_SMS', 'SYSTEM']).optional(),
  eventType: z.string().optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const loginEventsRouter = Router();

loginEventsRouter.use(authenticate);

loginEventsRouter.get(
  '/',
  authorize('LOGIN_AUDIT_VIEW'),
  enforceScope('READ'),
  async (req, res, next) => {
    try {
      const q = querySchema.parse(req.query);
      const principal = req.principal!;
      const isSuperAdmin = principal.roles.includes('SUPER_ADMIN');
      const allowedUserIds = isSuperAdmin
        ? undefined
        : (await getManagedUserIdsDb(principal)) ?? [];
      const rows = await loginEventsRepository.list({
        collegeId: principal.collegeId,
        isSuperAdmin,
        allowedUserIds,
        search: q.search,
        userId: q.userId,
        outcome: q.outcome,
        method: q.method as LoginMethod | undefined,
        eventType: q.eventType as LoginEventType | undefined,
        fromDate: q.fromDate,
        toDate: q.toDate,
        limit: q.limit,
      });
      sendSuccess(res, rows);
    } catch (err) {
      next(err);
    }
  }
);

loginEventsRouter.post(
  '/export',
  authorize('LOGIN_AUDIT_EXPORT'),
  enforceScope('READ'),
  async (req, res, next) => {
    try {
      const principal = req.principal!;
      const format = typeof req.body?.format === 'string' ? req.body.format.toUpperCase() : 'EXCEL';
      const rowCount = Number(req.body?.rowCount ?? 0);
      const courseId = principal.roles.includes('COLLEGE_ADMIN')
        ? principal.resolvedCourseIds[0] ?? null
        : null;
      await writeAuditLog({
        actorUserId: principal.userId,
        actorName: principal.fullName,
        actorRole: principal.roles[0] ?? 'COLLEGE_ADMIN',
        actionCode: 'LOGIN_AUDIT_EXPORT',
        entityName: 'login_events',
        entityRecordId: 'BATCH',
        courseId,
        source: 'API',
        remarks: `Exported ${rowCount} sign-in audit rows as ${format}`,
      });
      sendSuccess(res, { audited: true });
    } catch (err) {
      next(err);
    }
  }
);
