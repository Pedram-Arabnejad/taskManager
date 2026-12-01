import { randomUUID } from 'node:crypto';

import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import type { AppContainer } from './container';
import { errorHandler } from './presentation/http/middlewares/error-handler';
import { notFoundHandler } from './presentation/http/middlewares/not-found';
import { createRateLimiter } from './presentation/http/middlewares/rate-limit';
import { requestId } from './presentation/http/middlewares/request-id';
import { createAdminRouter } from './presentation/http/routes/admin.routes';
import { createAuthRouter } from './presentation/http/routes/auth.routes';
import { createDocsRouter } from './presentation/http/routes/docs.routes';
import { createHealthRouter } from './presentation/http/routes/health.routes';
import { createProjectRouter } from './presentation/http/routes/project.routes';
import { createTaskRouter } from './presentation/http/routes/task.routes';

const BODY_LIMIT = '100kb';
const HEALTH_PATH = '/health';
const API_PREFIX = '/api/v1';

/**
 * App factory: builds a fully wired Express app without opening a port,
 * which is what makes supertest based integration tests possible.
 *
 * Middleware order (part 1.9 of the spec):
 * request-id -> logger -> helmet -> cors -> body parser -> rate limit
 * -> routes -> not-found -> error-handler
 */
export function createApp(container: AppContainer): Express {
  const app = express();
  const { env } = container;
  const windowMs = env.RATE_LIMIT_WINDOW_SECONDS * 1000;

  app.disable('x-powered-by');

  if (env.TRUST_PROXY > 0) {
    // Behind N reverse proxies, rate limits must key on the real client address.
    app.set('trust proxy', env.TRUST_PROXY);
  }

  app.use(requestId);
  app.use(
    pinoHttp({
      logger: container.logger,
      genReqId: (_req, res) => {
        const header = res.getHeader('x-request-id');
        return typeof header === 'string' ? header : randomUUID();
      },
      autoLogging: { ignore: (req) => req.url === HEALTH_PATH },
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) {
          return 'error';
        }
        return res.statusCode >= 400 ? 'warn' : 'info';
      },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));
  app.use(express.json({ limit: BODY_LIMIT }));

  const globalLimiter = createRateLimiter({ windowMs, limit: env.RATE_LIMIT_GLOBAL_MAX });
  const authLimiter = createRateLimiter({ windowMs, limit: env.RATE_LIMIT_AUTH_MAX });

  app.use(HEALTH_PATH, createHealthRouter(container.healthProbe));
  app.use('/docs', createDocsRouter());

  app.use(API_PREFIX, globalLimiter);

  app.use(
    `${API_PREFIX}/auth`,
    authLimiter,
    createAuthRouter({
      controller: container.authController,
      authenticate: container.authenticate,
    }),
  );

  app.use(
    `${API_PREFIX}/projects`,
    createProjectRouter({
      projectController: container.projectController,
      taskController: container.taskController,
      authenticate: container.authenticate,
    }),
  );

  app.use(
    `${API_PREFIX}/tasks`,
    createTaskRouter({
      controller: container.taskController,
      authenticate: container.authenticate,
    }),
  );

  app.use(
    `${API_PREFIX}/admin`,
    createAdminRouter({
      controller: container.adminController,
      authenticate: container.authenticate,
      authorize: container.authorize,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
