import type { NextFunction, Request, Response } from 'express';
import { sendError } from '../utils/response.js';
import {
  getAllowedCourseIds,
  NO_COURSE_ASSIGNED_MESSAGE,
} from './courseScope.js';

export function enforceScope(requiredLevel: 'READ' | 'WRITE' = 'READ') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return;
    }

    if (principal.roles.includes('SUPER_ADMIN')) {
      next();
      return;
    }

    if (principal.roles.includes('COLLEGE_ADMIN')) {
      const allowed = getAllowedCourseIds(principal);
      if (allowed !== 'ALL' && allowed.length === 0) {
        sendError(res, 403, 'OUT_OF_SCOPE', NO_COURSE_ASSIGNED_MESSAGE);
        return;
      }
      next();
      return;
    }

    // Deny by default if scoped user has zero matching active scopes/assignments
    const scopes = principal.scopes ?? [];
    const hasAssignments = (principal.assignments?.length ?? 0) > 0;
    if (scopes.length === 0 && !hasAssignments) {
      sendError(
        res,
        403,
        'OUT_OF_SCOPE',
        'No active academic data scope assigned to your account.'
      );
      return;
    }

    if (
      requiredLevel === 'WRITE' &&
      !scopes.some((s) => s.accessLevel === 'WRITE') &&
      !hasAssignments
    ) {
      sendError(
        res,
        403,
        'READ_ONLY_SCOPE',
        'Your assigned data scope permits read access only.'
      );
      return;
    }

    next();
  };
}
