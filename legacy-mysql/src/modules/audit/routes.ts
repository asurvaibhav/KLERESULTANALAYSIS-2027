import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { auditController } from './controller.js';
import { auditQuerySchema } from './schema.js';

export const auditRouter = Router();

auditRouter.use(authenticate);
auditRouter.get(
  '/',
  authorize('AUDIT_VIEW'),
  enforceScope('READ'),
  validate(auditQuerySchema, 'query'),
  auditController.list
);
