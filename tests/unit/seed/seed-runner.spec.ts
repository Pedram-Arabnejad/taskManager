import type { PrismaClient } from '@prisma/client';

import { runSeedCommand } from '../../../prisma/seed-runner';

const ADMIN_SECRET = 'admin-seed-passphrase-1';
const DEMO_SECRET = 'demo-seed-passphrase-2';

function buildIo(): {
  log: jest.Mock<void, [string]>;
  error: jest.Mock<void, [string, unknown?]>;
} {
  return { log: jest.fn<void, [string]>(), error: jest.fn<void, [string, unknown?]>() };
}

describe('runSeedCommand', () => {
  it('should exit 1 and never create a database client when NODE_ENV is production', async () => {
    const io = buildIo();
    const createClient = jest.fn<PrismaClient, []>();

    const exitCode = await runSeedCommand(
      {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:pw@localhost:5432/taskflow',
        SEED_ADMIN_PASSWORD: ADMIN_SECRET,
        SEED_DEMO_PASSWORD: DEMO_SECRET,
      },
      createClient,
      io,
    );

    expect(exitCode).toBe(1);
    expect(createClient).not.toHaveBeenCalled();
    expect(io.log).not.toHaveBeenCalled();
    expect(io.error).toHaveBeenCalledTimes(1);
    expect(io.error.mock.calls[0]?.[0]).toMatch(/production/);
  });

  it('should exit 1 and never create a database client when the database is not local', async () => {
    const io = buildIo();
    const createClient = jest.fn<PrismaClient, []>();

    const exitCode = await runSeedCommand(
      {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://app:pw@prod-db.example.com:5432/taskflow',
        SEED_ADMIN_PASSWORD: ADMIN_SECRET,
        SEED_DEMO_PASSWORD: DEMO_SECRET,
      },
      createClient,
      io,
    );

    expect(exitCode).toBe(1);
    expect(createClient).not.toHaveBeenCalled();
    expect(io.error.mock.calls[0]?.[0]).toMatch(/is not local/);
  });

  it('should exit 1 and never create a database client when the demo password is not configured', async () => {
    const io = buildIo();
    const createClient = jest.fn<PrismaClient, []>();

    const exitCode = await runSeedCommand(
      {
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://app:pw@localhost:5432/taskflow',
        SEED_ADMIN_PASSWORD: ADMIN_SECRET,
      },
      createClient,
      io,
    );

    expect(exitCode).toBe(1);
    expect(createClient).not.toHaveBeenCalled();
    expect(io.error.mock.calls[0]?.[0]).toMatch(/SEED_DEMO_PASSWORD must be set explicitly/);
  });
});
