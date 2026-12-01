import path from 'node:path';

import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';

const OPENAPI_FILE = 'openapi.yaml';

/**
 * Serves the committed OpenAPI document and the Swagger UI that reads it.
 * The YAML file is copied next to the compiled routes by `scripts/copy-static.mjs`,
 * so the same relative path works in dev (tsx) and in the built image.
 */
export function createDocsRouter(): Router {
  const router = Router();
  const specPath = path.join(__dirname, '..', 'openapi', OPENAPI_FILE);

  router.get(`/${OPENAPI_FILE}`, (_req, res) => {
    res.sendFile(specPath);
  });

  router.use(
    '/',
    swaggerUi.serve,
    swaggerUi.setup(undefined, {
      customSiteTitle: 'TaskFlow API docs',
      swaggerUrl: `/docs/${OPENAPI_FILE}`,
    }),
  );

  return router;
}
