import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { studentsController } from './controller.js';
import { upsertStudentSchema } from './schema.js';

export const studentsRouter = Router();

studentsRouter.use(authenticate);
studentsRouter.get('/', authorize('STUDENT_VIEW'), enforceScope('READ'), studentsController.list);
studentsRouter.post(
  '/',
  authorize('STUDENT_CREATE'),
  enforceScope('WRITE'),
  validate(upsertStudentSchema),
  auditMutation('STUDENT_SAVE', 'students'),
  studentsController.save
);
