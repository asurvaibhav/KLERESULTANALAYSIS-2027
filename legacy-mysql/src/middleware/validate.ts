import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { sendError } from '../utils/response.js';

export function validate<T>(schema: ZodSchema<T>, source: 'body' | 'query' = 'body') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(source === 'body' ? req.body : req.query);
    if (!parsed.success) {
      const msg = parsed.error.errors
        .map((e) => `${e.path.join('.') || 'input'}: ${e.message}`)
        .join('; ');
      sendError(res, 400, 'VALIDATION_ERROR', msg);
      return;
    }
    if (source === 'body') {
      req.body = parsed.data;
    }
    next();
  };
}
