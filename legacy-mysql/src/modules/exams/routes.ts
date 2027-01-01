import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { examsController } from './controller.js';
import {
  saveAssessmentConfigSchema,
  saveAssessmentConfigsBatchSchema,
  updateExamStatusSchema,
  upsertExamSchema,
} from './schema.js';

export const examsRouter = Router();

examsRouter.use(authenticate);
examsRouter.get('/', authorize('EXAM_VIEW'), enforceScope('READ'), examsController.list);
examsRouter.get('/configs', authorize('EXAM_VIEW'), enforceScope('READ'), examsController.listConfigs);
examsRouter.post(
  '/',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(upsertExamSchema),
  auditMutation('EXAM_CREATE', 'exam_instances'),
  examsController.saveExam
);
examsRouter.put(
  '/:id',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(upsertExamSchema),
  auditMutation('EXAM_UPDATE', 'exam_instances'),
  examsController.saveExam
);
examsRouter.patch(
  '/:id/status',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(updateExamStatusSchema),
  auditMutation('EXAM_STATUS_CHANGE', 'exam_instances'),
  examsController.updateStatus
);
examsRouter.get(
  '/:id/marks-lock',
  authorize('EXAM_VIEW'),
  enforceScope('READ'),
  examsController.getMarksLockStatus
);
examsRouter.post(
  '/configs',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(saveAssessmentConfigSchema),
  auditMutation('ASSESSMENT_CONFIG_SAVE', 'assessment_configs'),
  examsController.saveConfig
);
examsRouter.put(
  '/:id/assessment-configs',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(saveAssessmentConfigsBatchSchema),
  auditMutation('ASSESSMENT_CONFIG_SAVE', 'assessment_configs'),
  examsController.saveConfigsBatch
);

export const assessmentConfigsRouter = Router();
assessmentConfigsRouter.use(authenticate);
assessmentConfigsRouter.get(
  '/',
  authorize('EXAM_VIEW'),
  enforceScope('READ'),
  examsController.listConfigs
);
assessmentConfigsRouter.post(
  '/',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(saveAssessmentConfigSchema),
  auditMutation('ASSESSMENT_CONFIG_SAVE', 'assessment_configs'),
  examsController.saveConfig
);
assessmentConfigsRouter.put(
  '/:id',
  authorize('EXAM_EDIT'),
  enforceScope('WRITE'),
  validate(saveAssessmentConfigSchema),
  auditMutation('ASSESSMENT_CONFIG_SAVE', 'assessment_configs'),
  examsController.saveConfig
);
