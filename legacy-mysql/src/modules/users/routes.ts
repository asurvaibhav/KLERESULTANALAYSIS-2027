import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { usersController } from './controller.js';
import {
  resendCredentialsSchema,
  toggleStatusSchema,
  upsertUserSchema,
} from './schema.js';

export const usersRouter = Router();

usersRouter.use(authenticate);
usersRouter.get('/', authorize('USERS_VIEW'), enforceScope('READ'), usersController.list);
usersRouter.post(
  '/',
  authorize('USERS_CREATE'),
  enforceScope('WRITE'),
  validate(upsertUserSchema),
  usersController.create
);
usersRouter.put(
  '/:id',
  authorize('USERS_EDIT'),
  enforceScope('WRITE'),
  validate(upsertUserSchema),
  auditMutation('USER_UPDATE', 'users'),
  usersController.update
);
usersRouter.post(
  '/:id/reveal-credentials',
  authorize('USERS_CREATE'),
  enforceScope('WRITE'),
  usersController.revealCredentials
);
usersRouter.post(
  '/:id/resend-credentials',
  authorize('CREDENTIALS_RESEND'),
  enforceScope('WRITE'),
  validate(resendCredentialsSchema),
  usersController.resendCredentials
);
usersRouter.post(
  '/:id/resend-invite',
  authorize('CREDENTIALS_RESEND'),
  enforceScope('WRITE'),
  validate(resendCredentialsSchema),
  usersController.resendCredentials
);
usersRouter.patch(
  '/:id/status',
  authorize('USERS_EDIT'),
  enforceScope('WRITE'),
  validate(toggleStatusSchema),
  auditMutation('USER_STATUS_CHANGE', 'users'),
  usersController.toggleStatus
);
usersRouter.post(
  '/:id/unlock',
  authorize('USERS_EDIT'),
  enforceScope('WRITE'),
  auditMutation('USER_LOCK_RESET', 'users'),
  usersController.unlock
);
usersRouter.post(
  '/:id/reset-lock',
  authorize('USERS_EDIT'),
  enforceScope('WRITE'),
  auditMutation('USER_LOCK_RESET', 'users'),
  usersController.unlock
);
usersRouter.get(
  '/:id/login-events',
  authorize('USERS_VIEW'),
  enforceScope('READ'),
  usersController.getLoginEvents
);
