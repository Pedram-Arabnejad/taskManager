import { Role, TaskPriority, TaskStatus, type PrismaClient } from '@prisma/client';
import argon2 from 'argon2';

import { resolveSeedSettings, UnsafeSeedError, type SeedSettings } from './seed-guard';

const ADMIN_EMAIL = 'admin@taskflow.dev';
const DEMO_EMAIL = 'demo@taskflow.dev';
/** Same OWASP baseline as the application hasher, so seeded users behave like real ones. */
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

interface SeedTask {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueInDays: number | null;
}

const DEMO_PROJECTS: Array<{ name: string; description: string; tasks: SeedTask[] }> = [
  {
    name: 'Portfolio backend',
    description:
      'Three production-shaped services that show architecture decisions, not just CRUD.',
    tasks: [
      {
        title: 'Finish the TaskFlow API',
        description: 'Clean Architecture layers, refresh token rotation and the status workflow.',
        status: TaskStatus.IN_PROGRESS,
        priority: TaskPriority.HIGH,
        dueInDays: 3,
      },
      {
        title: 'Write the architecture decision records',
        description: 'One short paragraph per decision, with the trade-off spelled out.',
        status: TaskStatus.TODO,
        priority: TaskPriority.MEDIUM,
        dueInDays: 7,
      },
      {
        title: 'Set up the CI pipeline',
        description: 'Install, lint, typecheck, test against a real Postgres, build.',
        status: TaskStatus.DONE,
        priority: TaskPriority.MEDIUM,
        dueInDays: null,
      },
    ],
  },
  {
    name: 'Personal',
    description: 'Everything that is not the portfolio.',
    tasks: [
      {
        title: 'Review the pull requests',
        description: 'Read the diff, not just the green check.',
        status: TaskStatus.TODO,
        priority: TaskPriority.LOW,
        dueInDays: 1,
      },
      {
        title: 'Update the resume',
        description: 'One line per project, with the technology and the outcome.',
        status: TaskStatus.TODO,
        priority: TaskPriority.HIGH,
        dueInDays: 14,
      },
      {
        title: 'Book the dentist',
        description: 'Overdue by two months.',
        status: TaskStatus.DONE,
        priority: TaskPriority.LOW,
        dueInDays: null,
      },
    ],
  },
];

export interface SeedIo {
  log(message: string): void;
  error(message: string, cause?: unknown): void;
}

function dueDateFromNow(days: number | null): Date | null {
  if (days === null) {
    return null;
  }

  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

async function seedAdmin(
  prisma: PrismaClient,
  settings: SeedSettings,
  log: (message: string) => void,
): Promise<void> {
  const passwordHash = await argon2.hash(settings.adminPassword, ARGON2_OPTIONS);

  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { passwordHash, role: Role.ADMIN },
    create: { email: ADMIN_EMAIL, passwordHash, name: 'TaskFlow Admin', role: Role.ADMIN },
  });

  log(`admin ready: ${ADMIN_EMAIL}`);
}

async function seedDemoUser(
  prisma: PrismaClient,
  settings: SeedSettings,
  log: (message: string) => void,
): Promise<void> {
  const passwordHash = await argon2.hash(settings.demoPassword, ARGON2_OPTIONS);

  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { passwordHash },
    create: { email: DEMO_EMAIL, passwordHash, name: 'Demo User', role: Role.USER },
  });

  // Re-seeding must be idempotent: projects cascade to their tasks.
  await prisma.project.deleteMany({ where: { ownerId: user.id } });

  let taskCount = 0;

  for (const project of DEMO_PROJECTS) {
    const createdProject = await prisma.project.create({
      data: {
        ownerId: user.id,
        name: project.name,
        description: project.description,
      },
    });

    for (const task of project.tasks) {
      await prisma.task.create({
        data: {
          projectId: createdProject.id,
          title: task.title,
          description: task.description,
          status: task.status,
          priority: task.priority,
          dueDate: dueDateFromNow(task.dueInDays),
          completedAt: task.status === TaskStatus.DONE ? new Date() : null,
        },
      });
      taskCount += 1;
    }
  }

  log(`demo user ready: ${DEMO_EMAIL} (${DEMO_PROJECTS.length} projects, ${taskCount} tasks)`);
}

/** Idempotent: running it twice leaves the same admin, demo user, projects and tasks. */
export async function seedDatabase(
  prisma: PrismaClient,
  settings: SeedSettings,
  log: (message: string) => void,
): Promise<void> {
  await seedAdmin(prisma, settings, log);
  await seedDemoUser(prisma, settings, log);
}

/**
 * CLI entry point. The safety checks run first and the database client is only
 * created once they pass, so an unsafe run never opens a connection.
 * Returns the process exit code.
 */
export async function runSeedCommand(
  env: NodeJS.ProcessEnv,
  createClient: () => PrismaClient,
  io: SeedIo,
): Promise<number> {
  let settings: SeedSettings;

  try {
    settings = resolveSeedSettings(env);
  } catch (error) {
    if (error instanceof UnsafeSeedError) {
      io.error(error.message);
      return 1;
    }

    throw error;
  }

  const prisma = createClient();

  try {
    await seedDatabase(prisma, settings, (message) => io.log(message));
    io.log('seeding complete');

    return 0;
  } catch (error) {
    io.error('seeding failed', error);

    return 1;
  } finally {
    await prisma.$disconnect();
  }
}
