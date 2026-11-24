import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

import { DomainError, type ErrorDetail } from '../../../domain/errors/domain-errors';
import { logger } from '../../../infrastructure/logging/logger';
import { sendError } from '../respond-error';

function zodDetails(error: ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    field: issue.path.map(String).join('.') || 'body',
    message: issue.message,
  }));
}

function isBodyParseError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error as { type?: unknown }).type === 'entity.parse.failed'
  );
}

function isPayloadTooLargeError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    (error as { type?: unknown }).type === 'entity.too.large'
  );
}

/**
 * Single exit point for every failure. Guarantees the documented error shape
 * (part 0.4 of the spec) and never leaks stack traces or internal messages on 5xx.
 */
export function errorHandler(
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (error instanceof DomainError) {
    sendError(res, error.httpStatus, error.code, error.message, error.details);
    return;
  }

  if (error instanceof ZodError) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Request validation failed', zodDetails(error));
    return;
  }

  if (isBodyParseError(error)) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Request body is not valid JSON');
    return;
  }

  if (isPayloadTooLargeError(error)) {
    sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the 100kb limit');
    return;
  }

  logger.error({ err: error, requestId: req.requestId }, 'unhandled error');
  sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred');
}
