import type { Server } from 'node:http';

import { createApp } from './app';
import { env } from './config/env';
import { createContainer } from './container';
import { logger } from './infrastructure/logging/logger';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const TOKEN_PURGE_INTERVAL_MS = 60 * 60 * 1000;

const container = createContainer();
const app = createApp(container);

const server: Server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, 'taskflow api started');
});

/** Expired refresh tokens are useless; delete them so the table does not grow forever. */
function purgeExpiredRefreshTokens(): void {
  container.refreshTokens
    .deleteExpired()
    .then((removed) => {
      if (removed > 0) {
        logger.info({ removed }, 'purged expired refresh tokens');
      }
    })
    .catch((error: unknown) => {
      logger.error({ err: error }, 'failed to purge expired refresh tokens');
    });
}

purgeExpiredRefreshTokens();
const purgeTimer = setInterval(purgeExpiredRefreshTokens, TOKEN_PURGE_INTERVAL_MS);
purgeTimer.unref();

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'shutdown requested');
  clearInterval(purgeTimer);

  const forceExit = setTimeout(() => {
    logger.error({ signal }, 'graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  server.close((error) => {
    if (error) {
      logger.error({ err: error }, 'error while closing the http server');
      process.exit(1);
    }

    logger.info('http server closed');

    container.prisma
      .$disconnect()
      .then(() => {
        logger.info('database connection closed');
        process.exit(0);
      })
      .catch((disconnectError: unknown) => {
        logger.error({ err: disconnectError }, 'error while closing the database connection');
        process.exit(1);
      });
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
