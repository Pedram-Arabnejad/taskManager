import request from 'supertest';

import { createTestApp } from '../helpers/test-app';

describe('HTTP hardening', () => {
  it('should set the helmet security headers', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/health').expect(200);

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('should not advertise the framework', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/health').expect(200);

    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('should allow an origin listed in CORS_ORIGINS', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .options('/api/v1/projects')
      .set('origin', 'http://localhost:5173')
      .set('access-control-request-method', 'GET');

    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('should not allow an origin that is not listed in CORS_ORIGINS', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .options('/api/v1/projects')
      .set('origin', 'https://evil.example.com')
      .set('access-control-request-method', 'GET');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('should reject a body over the 100kb limit with 413', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'big@example.com', password: 'Password1', name: 'x'.repeat(120_000) });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('should answer 400 with the standard envelope when validation fails', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.length).toBeGreaterThan(0);
    expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
  });

  it('should answer 401 with the standard envelope when the token is missing', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/v1/projects');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
    expect(response.body.error.requestId).toBeDefined();
  });

  it('should answer 403 with the standard envelope when the role is not allowed', async () => {
    const testApp = createTestApp();
    const { token } = testApp.issueToken();

    const response = await request(testApp.app)
      .get('/api/v1/admin/users')
      .set('authorization', `Bearer ${token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('should answer 404 with the standard envelope for unknown routes', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/v1/nope');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
