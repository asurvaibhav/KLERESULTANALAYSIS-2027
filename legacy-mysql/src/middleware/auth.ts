import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { sendError } from '../utils/response.js';
import {
  resolveFreshPrincipal,
  type FreshPrincipal,
} from './courseScope.js';

export interface AuthenticatedPrincipal {
  userId: number;
  collegeId: number | null;
  username: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  scopes: Array<{
    scopeType: string;
    scopeRecordId: number;
    accessLevel: 'READ' | 'WRITE';
  }>;
  resolvedCourseIds?: number[];
  assignments?: Array<{
    offeringId: number;
    courseId: number;
    isFaculty: boolean;
    isSubjectIncharge: boolean;
  }>;
}

declare global {
  namespace Express {
    interface Request {
      principal?: FreshPrincipal;
      auditCourseId?: number | null;
    }
  }
}

export async function authenticate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication token required.');
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  let decoded: AuthenticatedPrincipal & { tokenType?: string };
  try {
    decoded = jwt.verify(
      token,
      env.jwt.accessSecret
    ) as AuthenticatedPrincipal & { tokenType?: string };
  } catch {
    sendError(res, 401, 'INVALID_TOKEN', 'Session expired or invalid token.');
    return;
  }

  if (decoded.tokenType && decoded.tokenType !== 'ACCESS') {
    sendError(
      res,
      401,
      'INVALID_TOKEN',
      'Session token is not valid for API access.'
    );
    return;
  }

  try {
    const fresh = await resolveFreshPrincipal(decoded.userId);
    if (!fresh || fresh.accountStatus !== 'active') {
      sendError(
        res,
        401,
        'UNAUTHORIZED',
        'Account is inactive, locked, or no longer exists.'
      );
      return;
    }
    req.principal = fresh;
    next();
  } catch (err) {
    next(err);
  }
}
