import type { NextFunction, Request, Response } from 'express';
import { sendError } from '../utils/response.js';

export function authorize(requiredPermission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const principal = req.principal;
    if (!principal) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return;
    }
    if (!principal.permissions.includes(requiredPermission)) {
      sendError(
        res,
        403,
        'FORBIDDEN',
        `Missing required permission: ${requiredPermission}`
      );
      return;
    }
    next();
  };
}
