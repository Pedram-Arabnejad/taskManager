import type { NextFunction, Request, Response } from 'express';

import { NotFoundError } from '../../../src/domain/errors/domain-errors';
import { errorHandler } from '../../../src/presentation/http/middlewares/error-handler';

interface FakeResponse {
  response: Response;
  status: jest.Mock;
  json: jest.Mock;
}

function createResponse(): FakeResponse {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });

  const response = { req: { requestId: 'req-123' }, status } as unknown as Response;

  return { response, status, json };
}

const request = {} as Request;
const next = jest.fn() as unknown as NextFunction;

describe('errorHandler', () => {
  it('should map a domain error to its status, code and details', () => {
    const { response, status, json } = createResponse();

    errorHandler(new NotFoundError('Project not found'), request, response, next);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      error: { code: 'NOT_FOUND', message: 'Project not found', requestId: 'req-123' },
    });
  });

  it('should hide internal messages and stack traces on an unexpected error', () => {
    const { response, status, json } = createResponse();
    const leaky = new Error('connect ECONNREFUSED postgresql://app:secret@db:5432');

    errorHandler(leaky, request, response, next);

    expect(status).toHaveBeenCalledWith(500);
    const body = json.mock.calls[0]?.[0] as { error: Record<string, unknown> };
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.error.message).toBe('An unexpected error occurred');
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(body)).not.toContain('secret');
    expect(body.error).not.toHaveProperty('stack');
  });
});
