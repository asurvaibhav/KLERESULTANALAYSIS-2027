import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { requireSuperAdmin } from '../../middleware/courseScope.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { academicYearController } from './controller.js';
import { createYearSchema } from './schema.js';

export const academicYearRouter = Router();

academicYearRouter.use(authenticate);
academicYearRouter.get('/', authorize('ACADEMIC_YEAR_VIEW'), academicYearController.listYears);
academicYearRouter.get('/offerings', authorize('ACADEMIC_YEAR_VIEW'), enforceScope('READ'), academicYearController.listOfferings);
academicYearRouter.post(
  '/',
  authorize('ACADEMIC_YEAR_CREATE'),
  requireSuperAdmin,
  validate(createYearSchema),
  auditMutation('ACADEMIC_YEAR_CREATE', 'academic_years'),
  academicYearController.createCurrentYear
);
