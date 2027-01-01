import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { reviewController } from './controller.js';
import { reviewDecisionSchema } from './schema.js';

export const reviewRouter = Router();

reviewRouter.use(authenticate);
reviewRouter.get('/', authorize('MARKS_APPROVE'), enforceScope('READ'), reviewController.list);
reviewRouter.post(
  '/:id/decision',
  authorize('MARKS_APPROVE'),
  enforceScope('WRITE'),
  validate(reviewDecisionSchema),
  auditMutation('MARKS_REVIEW_DECISION', 'marks_submissions'),
  reviewController.decide
);
