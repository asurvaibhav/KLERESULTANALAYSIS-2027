import { Router } from 'express';
import { auditMutation } from '../../middleware/audit.js';
import { authenticate } from '../../middleware/auth.js';
import { authorize } from '../../middleware/rbac.js';
import { enforceScope } from '../../middleware/scope.js';
import { validate } from '../../middleware/validate.js';
import { allocationsController } from './controller.js';
import { saveAllocationSchema } from './schema.js';

export const allocationsRouter = Router();

allocationsRouter.use(authenticate);
allocationsRouter.get(
  '/',
  authorize('ALLOCATION_VIEW'),
  enforceScope('READ'),
  allocationsController.list
);
allocationsRouter.post(
  '/',
  authorize('ALLOCATION_CREATE'),
  enforceScope('WRITE'),
  validate(saveAllocationSchema),
  auditMutation('ALLOCATION_CREATE', 'faculty_offering_assignments'),
  allocationsController.save
);
allocationsRouter.put(
  '/:id',
  authorize('ALLOCATION_CREATE'),
  enforceScope('WRITE'),
  validate(saveAllocationSchema),
  auditMutation('ALLOCATION_UPDATE', 'faculty_offering_assignments'),
  allocationsController.save
);
allocationsRouter.patch(
  '/:id/toggle-status',
  authorize('ALLOCATION_CREATE'),
  enforceScope('WRITE'),
  auditMutation('ALLOCATION_STATUS_CHANGE', 'faculty_offering_assignments'),
  allocationsController.toggleStatus
);
allocationsRouter.patch(
  '/:id/end',
  authorize('ALLOCATION_CREATE'),
  enforceScope('WRITE'),
  auditMutation('ALLOCATION_END', 'faculty_offering_assignments'),
  allocationsController.end
);
