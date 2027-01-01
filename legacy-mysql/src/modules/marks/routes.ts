import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { marksController } from './controller.js';
import { saveMarksDraftSchema, submitBatchSchema } from './schema.js';

export const marksRouter = Router();

marksRouter.use(authenticate);
marksRouter.get('/grid', authorize('MARKS_VIEW'), enforceScope('READ'), marksController.getGrid);
marksRouter.post(
  '/draft',
  authorize('MARKS_EDIT'),
  enforceScope('WRITE'),
  validate(saveMarksDraftSchema),
  auditMutation('MARKS_DRAFT_SAVE', 'marks_entries'),
  marksController.saveDraft
);
marksRouter.post(
  '/submit',
  authorize('MARKS_SUBMIT'),
  enforceScope('WRITE'),
  validate(submitBatchSchema),
  auditMutation('MARKS_SUBMIT', 'marks_submissions'),
  marksController.submitBatch
);
