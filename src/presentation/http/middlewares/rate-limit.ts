import type { RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';

import { sendError } from '../respond-error';

export interface RateLimiterOptions {
  readonly windowMs: number;
  readonly limit: number;
}

/**
 * Fixed-window limiter that answers with the standard error envelope
 * (`429 RATE_LIMITED`) and the draft-7 `RateLimit-*` headers.
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      sendError(res, 429, 'RATE_LIMITED', 'Too many requests, please slow down');
    },
  });
}
