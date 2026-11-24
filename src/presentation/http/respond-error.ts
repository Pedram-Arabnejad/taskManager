import type { Response } from 'express';

import type { ErrorDetail } from '../../domain/errors/domain-errors';

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: ErrorDetail[];
    requestId: string;
  };
}

/**
 * Writes the single documented error shape (spec part 0.4).
 * Every failure path funnels through here so `code`, `details` and `requestId`
 * can never drift between middlewares.
 */
export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: ErrorDetail[],
): void {
  const body: ErrorEnvelope = {
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
      requestId: res.req.requestId,
    },
  };

  res.status(status).json(body);
}
