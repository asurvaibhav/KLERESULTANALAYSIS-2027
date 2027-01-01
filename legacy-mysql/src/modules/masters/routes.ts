import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { requireSuperAdmin } from '../../middleware/courseScope.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { mastersController } from './controller.js';
import { upsertCourseSchema, upsertExamTypeSchema } from './schema.js';

export const mastersRouter = Router();

mastersRouter.use(authenticate);
mastersRouter.get('/', authorize('MASTERS_VIEW'), enforceScope('READ'), mastersController.list);
mastersRouter.post(
  '/courses',
  authorize('MASTERS_CREATE'),
  requireSuperAdmin,
  validate(upsertCourseSchema),
  auditMutation('MASTER_COURSE_SAVE', 'courses'),
  mastersController.saveCourse
);
mastersRouter.post(
  '/exam-types',
  authorize('MASTERS_CREATE'),
  requireSuperAdmin,
  validate(upsertExamTypeSchema),
  auditMutation('MASTER_CREATE', 'exam_types'),
  mastersController.saveExamType
);
mastersRouter.put(
  '/exam-types/:id',
  authorize('MASTERS_EDIT'),
  requireSuperAdmin,
  validate(upsertExamTypeSchema),
  auditMutation('MASTER_UPDATE', 'exam_types'),
  mastersController.saveExamType
);
