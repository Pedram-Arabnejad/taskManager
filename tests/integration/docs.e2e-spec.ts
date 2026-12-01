import request from 'supertest';

import { createTestApp } from '../helpers/test-app';

describe('API documentation', () => {
  it('should serve the committed OpenAPI document', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/docs/openapi.yaml').expect(200);

    expect(response.text).toContain('openapi: 3.0.3');
    expect(response.text).toContain('/api/v1/tasks/{taskId}/status');
  });

  it('should serve the Swagger UI page', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/docs/').expect(200);

    expect(response.text).toContain('swagger');
  });
});
