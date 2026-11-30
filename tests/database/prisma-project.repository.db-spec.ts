import { randomUUID } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';

import { Project } from '../../src/domain/entities/project';
import { Task } from '../../src/domain/entities/task';
import { User } from '../../src/domain/entities/user';
import { Email } from '../../src/domain/value-objects/email';
import { PrismaProjectRepository } from '../../src/infrastructure/repositories/prisma-project.repository';
import { PrismaTaskRepository } from '../../src/infrastructure/repositories/prisma-task.repository';
import { PrismaUserRepository } from '../../src/infrastructure/repositories/prisma-user.repository';
import { createTestPrismaClient, truncateAll } from '../helpers/database';

function projectAt(ownerId: string, name: string, createdAt: string): Project {
  const timestamp = new Date(createdAt);

  return Project.reconstitute({
    id: randomUUID(),
    ownerId,
    name,
    description: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
}

describe('PrismaProjectRepository', () => {
  let prisma: PrismaClient;
  let users: PrismaUserRepository;
  let projects: PrismaProjectRepository;
  let tasks: PrismaTaskRepository;

  async function createOwner(email: string): Promise<string> {
    const user = await users.create(
      User.create({ email: Email.create(email), passwordHash: 'hash', name: 'Owner' }),
    );

    return user.id;
  }

  beforeAll(() => {
    prisma = createTestPrismaClient();
    users = new PrismaUserRepository(prisma);
    projects = new PrismaProjectRepository(prisma);
    tasks = new PrismaTaskRepository(prisma);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should read back every field when a created project is loaded by id', async () => {
    const ownerId = await createOwner('owner@example.com');
    const created = await projects.create(
      Project.create({ ownerId, name: 'Portfolio', description: 'Three repos' }),
    );

    const found = await projects.findById(created.id);

    expect(found?.ownerId).toBe(ownerId);
    expect(found?.name).toBe('Portfolio');
    expect(found?.description).toBe('Three repos');
  });

  it('should return null when the id does not exist', async () => {
    expect(await projects.findById(randomUUID())).toBeNull();
  });

  it('should list only the owner projects, newest first, when listing by owner', async () => {
    const ownerId = await createOwner('owner@example.com');
    const strangerId = await createOwner('stranger@example.com');
    await projects.create(projectAt(ownerId, 'Oldest', '2026-01-01T00:00:00Z'));
    await projects.create(projectAt(ownerId, 'Newest', '2026-03-01T00:00:00Z'));
    await projects.create(projectAt(ownerId, 'Middle', '2026-02-01T00:00:00Z'));
    await projects.create(projectAt(strangerId, 'Not mine', '2026-04-01T00:00:00Z'));

    const page = await projects.findByOwner({ ownerId, page: { page: 1, limit: 20 } });

    expect(page.total).toBe(3);
    expect(page.items.map((project) => project.name)).toEqual(['Newest', 'Middle', 'Oldest']);
  });

  it('should match names case-insensitively and paginate when a search term is given', async () => {
    const ownerId = await createOwner('owner@example.com');
    await projects.create(projectAt(ownerId, 'Backend API', '2026-01-01T00:00:00Z'));
    await projects.create(projectAt(ownerId, 'api gateway', '2026-02-01T00:00:00Z'));
    await projects.create(projectAt(ownerId, 'Website', '2026-03-01T00:00:00Z'));

    const page = await projects.findByOwner({
      ownerId,
      search: 'API',
      page: { page: 2, limit: 1 },
    });

    expect(page.total).toBe(2);
    expect(page.items.map((project) => project.name)).toEqual(['Backend API']);
  });

  it('should persist name and description when a project is updated', async () => {
    const ownerId = await createOwner('owner@example.com');
    const project = await projects.create(Project.create({ ownerId, name: 'Draft' }));
    project.update({ name: 'Final', description: 'Shipped' });

    await projects.update(project);

    const reloaded = await projects.findById(project.id);
    expect(reloaded?.name).toBe('Final');
    expect(reloaded?.description).toBe('Shipped');
  });

  it('should cascade to its tasks when a project is deleted', async () => {
    const ownerId = await createOwner('owner@example.com');
    const project = await projects.create(Project.create({ ownerId, name: 'Doomed' }));
    const task = await tasks.create(Task.create({ projectId: project.id, title: 'Goes too' }));

    await projects.delete(project.id);

    expect(await projects.findById(project.id)).toBeNull();
    expect(await tasks.findById(task.id)).toBeNull();
  });
});
