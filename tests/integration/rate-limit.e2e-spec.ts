import request from 'supertest';

import { createTestApp } from '../helpers/test-app';

const LOGIN = '/api/v1/auth/login';
const CREDENTIALS = { email: 'nobody@example.com', password: 'Password1' };

describe('Rate limiting', () => {
  it('should return 429 RATE_LIMITED when the auth limit is exceeded', async () => {
    const { app } = createTestApp({ env: { RATE_LIMIT_AUTH_MAX: 2 } });

    await request(app).post(LOGIN).send(CREDENTIALS);
    await request(app).post(LOGIN).send(CREDENTIALS);
    const response = await request(app).post(LOGIN).send(CREDENTIALS);

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RATE_LIMITED');
    expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
    expect(response.headers['ratelimit']).toBeDefined();
  });

  it('should keep the global limit separate from the auth limit', async () => {
    const { app } = createTestApp({
      env: { RATE_LIMIT_GLOBAL_MAX: 10, RATE_LIMIT_AUTH_MAX: 2 },
    });

    await request(app).post(LOGIN).send(CREDENTIALS).expect(401);
    await request(app).post(LOGIN).send(CREDENTIALS).expect(401);
    await request(app).post(LOGIN).send(CREDENTIALS).expect(429);

    await request(app).get('/api/v1/projects').expect(401);
  });

  it('should throttle the api after the global limit is exceeded', async () => {
    const { app } = createTestApp({ env: { RATE_LIMIT_GLOBAL_MAX: 1 } });

    await request(app).get('/api/v1/projects');
    const response = await request(app).get('/api/v1/projects');

    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RATE_LIMITED');
  });

  it('should never throttle the liveness probe', async () => {
    const { app } = createTestApp({ env: { RATE_LIMIT_GLOBAL_MAX: 1 } });

    await request(app).get('/api/v1/projects').expect(401);
    await request(app).get('/api/v1/projects').expect(429);
    await request(app).get('/health').expect(200);
  });
});
