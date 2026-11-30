import { PrismaClient } from '@prisma/client';

/**
 * Helpers for the database-backed suites in `tests/database`.
 *
 * They talk to the Postgres named by `DATABASE_URL` (`taskflow_test` locally,
 * `app_test` in CI) and expect migrations to be applied already
 * (`pnpm prisma:deploy`). Suites run serially, so truncating before each test
 * is enough to keep them independent of each other.
 */
export function createTestPrismaClient(): PrismaClient {
  return new PrismaClient({ log: ['error'] });
}

/** Empties every table. CASCADE follows the foreign keys declared in the schema. */
export async function truncateAll(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRaw`TRUNCATE TABLE "tasks", "projects", "refresh_tokens", "users" CASCADE`;
}
