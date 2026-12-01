import type { PrismaClient } from '@prisma/client';

import { seedDatabase } from '../../prisma/seed-runner';
import { createTestPrismaClient, truncateAll } from '../helpers/database';

const SETTINGS = {
  adminPassword: 'admin-seed-passphrase-1',
  demoPassword: 'demo-seed-passphrase-2',
};

describe('seedDatabase', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrismaClient();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function counts(): Promise<{ users: number; projects: number; tasks: number }> {
    return {
      users: await prisma.user.count(),
      projects: await prisma.project.count(),
      tasks: await prisma.task.count(),
    };
  }

  it('should create the admin and the demo user with argon2id hashes', async () => {
    await seedDatabase(prisma, SETTINGS, () => undefined);

    const admin = await prisma.user.findUnique({ where: { email: 'admin@taskflow.dev' } });
    const demo = await prisma.user.findUnique({ where: { email: 'demo@taskflow.dev' } });

    expect(admin?.role).toBe('ADMIN');
    expect(demo?.role).toBe('USER');
    expect(admin?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(demo?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await counts()).toEqual({ users: 2, projects: 2, tasks: 6 });
  });

  it('should leave the same content when it runs twice', async () => {
    await seedDatabase(prisma, SETTINGS, () => undefined);
    await seedDatabase(prisma, SETTINGS, () => undefined);

    expect(await counts()).toEqual({ users: 2, projects: 2, tasks: 6 });
  });

  it('should restore the demo content when it was modified after the first run', async () => {
    await seedDatabase(prisma, SETTINGS, () => undefined);
    await prisma.task.deleteMany({ where: { title: 'Update the resume' } });

    await seedDatabase(prisma, SETTINGS, () => undefined);

    expect(await counts()).toEqual({ users: 2, projects: 2, tasks: 6 });
  });
});
