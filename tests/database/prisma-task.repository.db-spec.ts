import { randomUUID } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';

import { Project } from '../../src/domain/entities/project';
import { Task, TaskPriority, TaskStatus, type TaskProps } from '../../src/domain/entities/task';
import { User } from '../../src/domain/entities/user';
import { Email } from '../../src/domain/value-objects/email';
import { PrismaProjectRepository } from '../../src/infrastructure/repositories/prisma-project.repository';
import { PrismaTaskRepository } from '../../src/infrastructure/repositories/prisma-task.repository';
import { PrismaUserRepository } from '../../src/infrastructure/repositories/prisma-user.repository';
import { createTestPrismaClient, truncateAll } from '../helpers/database';

describe('PrismaTaskRepository', () => {
  let prisma: PrismaClient;
  let tasks: PrismaTaskRepository;
  let projectId: string;

  function taskWith(overrides: Partial<TaskProps> & Pick<TaskProps, 'title'>): Task {
    const createdAt = overrides.createdAt ?? new Date('2026-01-01T00:00:00Z');

    return Task.reconstitute({
      id: randomUUID(),
      projectId,
      description: null,
      status: TaskStatus.TODO,
      priority: TaskPriority.MEDIUM,
      dueDate: null,
      completedAt: null,
      createdAt,
      updatedAt: createdAt,
      ...overrides,
    });
  }

  beforeAll(() => {
    prisma = createTestPrismaClient();
    tasks = new PrismaTaskRepository(prisma);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    const owner = await new PrismaUserRepository(prisma).create(
      User.create({
        email: Email.create('owner@example.com'),
        passwordHash: 'hash',
        name: 'Owner',
      }),
    );
    const project = await new PrismaProjectRepository(prisma).create(
      Project.create({ ownerId: owner.id, name: 'Portfolio' }),
    );
    projectId = project.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should read back every field when a created task is loaded by id', async () => {
    const dueDate = new Date('2026-12-31T12:00:00Z');
    const created = await tasks.create(
      Task.create({
        projectId,
        title: 'Write tests',
        description: 'Against Postgres',
        priority: TaskPriority.HIGH,
        dueDate,
      }),
    );

    const found = await tasks.findById(created.id);

    expect(found?.projectId).toBe(projectId);
    expect(found?.title).toBe('Write tests');
    expect(found?.description).toBe('Against Postgres');
    expect(found?.status).toBe(TaskStatus.TODO);
    expect(found?.priority).toBe(TaskPriority.HIGH);
    expect(found?.dueDate?.toISOString()).toBe(dueDate.toISOString());
    expect(found?.completedAt).toBeNull();
  });

  it('should return null when the id does not exist', async () => {
    expect(await tasks.findById(randomUUID())).toBeNull();
  });

  it('should persist status and completedAt when the task moves to DONE and back', async () => {
    const task = await tasks.create(Task.create({ projectId, title: 'Ship it' }));
    task.changeStatus(TaskStatus.IN_PROGRESS);
    task.changeStatus(TaskStatus.DONE);

    await tasks.update(task);
    const done = await tasks.findById(task.id);

    expect(done?.status).toBe(TaskStatus.DONE);
    expect(done?.completedAt).toBeInstanceOf(Date);

    done?.changeStatus(TaskStatus.IN_PROGRESS);
    if (done !== null) {
      await tasks.update(done);
    }
    const reopened = await tasks.findById(task.id);

    expect(reopened?.status).toBe(TaskStatus.IN_PROGRESS);
    expect(reopened?.completedAt).toBeNull();
  });

  it('should filter by status, priority, dueBefore and search when listing tasks', async () => {
    await tasks.create(
      taskWith({
        title: 'Fix login bug',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        dueDate: new Date('2026-02-01T00:00:00Z'),
      }),
    );
    await tasks.create(
      taskWith({
        title: 'Fix typo',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.LOW,
        dueDate: new Date('2026-06-01T00:00:00Z'),
      }),
    );
    await tasks.create(taskWith({ title: 'Write docs', status: TaskStatus.TODO }));

    const page = { page: 1, limit: 20 };
    const byStatus = await tasks.findByProject({
      projectId,
      status: TaskStatus.IN_PROGRESS,
      page,
    });
    const byPriority = await tasks.findByProject({ projectId, priority: TaskPriority.HIGH, page });
    const byDue = await tasks.findByProject({
      projectId,
      dueBefore: new Date('2026-03-01T00:00:00Z'),
      page,
    });
    const bySearch = await tasks.findByProject({ projectId, search: 'FIX', page });

    expect(byStatus.total).toBe(2);
    expect(byPriority.items.map((task) => task.title)).toEqual(['Fix login bug']);
    expect(byDue.items.map((task) => task.title)).toEqual(['Fix login bug']);
    expect(bySearch.total).toBe(2);
  });

  it('should sort by the requested field and paginate when listing a project', async () => {
    const seed = [
      { title: 'Late', dueDate: '2026-09-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z' },
      { title: 'Early', dueDate: '2026-03-01T00:00:00Z', createdAt: '2026-01-03T00:00:00Z' },
      { title: 'Middle', dueDate: '2026-06-01T00:00:00Z', createdAt: '2026-01-02T00:00:00Z' },
    ];
    for (const row of seed) {
      await tasks.create(
        taskWith({
          title: row.title,
          dueDate: new Date(row.dueDate),
          createdAt: new Date(row.createdAt),
        }),
      );
    }

    const byDueAsc = await tasks.findByProject({
      projectId,
      sort: { field: 'dueDate', order: 'asc' },
      page: { page: 1, limit: 20 },
    });
    const defaultOrder = await tasks.findByProject({ projectId, page: { page: 1, limit: 20 } });
    const secondPage = await tasks.findByProject({
      projectId,
      sort: { field: 'createdAt', order: 'asc' },
      page: { page: 2, limit: 2 },
    });

    expect(byDueAsc.items.map((task) => task.title)).toEqual(['Early', 'Middle', 'Late']);
    expect(defaultOrder.items.map((task) => task.title)).toEqual(['Early', 'Middle', 'Late']);
    expect(secondPage.total).toBe(3);
    expect(secondPage.items.map((task) => task.title)).toEqual(['Early']);
  });

  it('should remove the row when a task is deleted', async () => {
    const task = await tasks.create(Task.create({ projectId, title: 'Temporary' }));

    await tasks.delete(task.id);

    expect(await tasks.findById(task.id)).toBeNull();
  });
});
