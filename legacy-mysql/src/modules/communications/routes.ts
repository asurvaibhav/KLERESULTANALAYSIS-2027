import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { requireSuperAdmin } from '../../middleware/courseScope.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { communicationsController } from './controller.js';
import {
  listCommunicationLogsSchema,
  testEmailSchema,
  testSmsSchema,
  updateSecuritySettingsSchema,
} from './schema.js';

export const communicationsRouter = Router();

communicationsRouter.use(authenticate);

communicationsRouter.get(
  '/settings/communications',
  authorize('COMMS_VIEW'),
  enforceScope('READ'),
  communicationsController.getSettings
);

communicationsRouter.post(
  '/settings/communications/test-email',
  requireSuperAdmin,
  authorize('COMMS_TEST'),
  validate(testEmailSchema),
  auditMutation('COMMS_TEST_EMAIL', 'notification_logs'),
  communicationsController.sendTestEmail
);

communicationsRouter.post(
  '/settings/communications/test-sms',
  requireSuperAdmin,
  authorize('COMMS_TEST'),
  validate(testSmsSchema),
  auditMutation('COMMS_TEST_SMS', 'notification_logs'),
  communicationsController.sendTestSms
);

communicationsRouter.put(
  '/settings/security',
  requireSuperAdmin,
  authorize('SECURITY_SETTINGS_EDIT'),
  validate(updateSecuritySettingsSchema),
  auditMutation('SECURITY_SETTINGS_UPDATE', 'communication_settings'),
  communicationsController.updateSecuritySettings
);

communicationsRouter.get(
  '/communications/logs',
  authorize('COMMS_VIEW'),
  enforceScope('READ'),
  validate(listCommunicationLogsSchema, 'query'),
  communicationsController.listLogs
);

communicationsRouter.post(
  '/communications/logs/:id/retry',
  authorize('COMMS_RETRY'),
  enforceScope('WRITE'),
  auditMutation('COMMS_LOG_RETRY', 'notification_logs'),
  communicationsController.retryLog
);
