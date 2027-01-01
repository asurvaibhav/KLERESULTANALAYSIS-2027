import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { resultsController } from './controller.js';
import { resultsQuerySchema } from './schema.js';

export const resultsRouter = Router();

resultsRouter.use(authenticate);
resultsRouter.get(
  '/analytics',
  authorize('RESULTS_VIEW'),
  enforceScope('READ'),
  validate(resultsQuerySchema, 'query'),
  resultsController.getAnalytics
);
