import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { logger } from '../utils/logger.js';
import { AppError, sendError } from '../utils/response.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      sendError(
        res,
        413,
        'PAYLOAD_TOO_LARGE',
        'Uploaded image exceeds the maximum allowed size.'
      );
      return;
    }
    sendError(res, 400, 'UPLOAD_ERROR', 'Invalid upload request.');
    return;
  }

  logger.error({ err }, 'Unhandled API error');
  sendError(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    'An unexpected server error occurred.'
  );
}
