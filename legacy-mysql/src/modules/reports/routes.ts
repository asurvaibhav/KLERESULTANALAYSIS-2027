import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { reportsController } from './controller.js';
import { exportAuditSchema } from './schema.js';

export const reportsRouter = Router();

reportsRouter.use(authenticate);
reportsRouter.get('/student/:studentId', authorize('REPORTS_VIEW'), enforceScope('READ'), reportsController.getStudent);
reportsRouter.post(
  '/exports/audit',
  authorize('REPORT_EXPORT'),
  enforceScope('READ'),
  validate(exportAuditSchema),
  auditMutation('REPORT_EXPORT', 'exports'),
  reportsController.recordExport
);
