import type { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { createApp } from '../../src/app';
import { createContainer, type AppContainer } from '../../src/container';
import { createTestPrismaClient, truncateAll } from '../helpers/database';

const API = '/api/v1';
const PASSWORD = 'Passw0rdTest1';

/**
 * Real HTTP stack against a real Postgres: the production container (Prisma
 * repositories, argon2id, JWT) is wired as-is, nothing is replaced by a fake.
 * Needs DATABASE_URL with migrations applied, like the `database` project.
 */
describe('HTTP flow against PostgreSQL', () => {
  let container: AppContainer;
  let app: ReturnType<typeof createApp>;
  let prisma: PrismaClient;

  beforeAll(() => {
    container = createContainer();
    app = createApp(container);
    prisma = createTestPrismaClient();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await container.prisma.$disconnect();
  });

  async function registerAndLogin(
    email: string,
  ): Promise<{ userId: string; accessToken: string; refreshToken: string }> {
    const registered = await request(app)
      .post(`${API}/auth/register`)
      .send({ email, password: PASSWORD, name: 'Tester' });
    expect(registered.status).toBe(201);

    const login = await request(app).post(`${API}/auth/login`).send({ email, password: PASSWORD });
    expect(login.status).toBe(200);

    return {
      userId: registered.body.user.id as string,
      accessToken: login.body.accessToken as string,
      refreshToken: login.body.refreshToken as string,
    };
  }

  it('should register, log in and read the profile with a real JWT and argon2 hash', async () => {
    const session = await registerAndLogin('flow@example.com');

    const stored = await prisma.user.findUnique({ where: { email: 'flow@example.com' } });
    expect(stored?.passwordHash.startsWith('$argon2id$')).toBe(true);

    const me = await request(app)
      .get(`${API}/auth/me`)
      .set('authorization', `Bearer ${session.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('flow@example.com');
    expect(me.body.user).not.toHaveProperty('passwordHash');
  });

  it('should answer 409 when the same email is registered twice with different casing', async () => {
    await registerAndLogin('dup@example.com');

    const response = await request(app)
      .post(`${API}/auth/register`)
      .send({ email: 'DUP@example.com', password: PASSWORD, name: 'Again' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('should rotate the refresh token in Postgres and revoke every session on reuse', async () => {
    const session = await registerAndLogin('rotate@example.com');

    const rotated = await request(app)
      .post(`${API}/auth/refresh`)
      .send({ refreshToken: session.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.refreshToken).not.toBe(session.refreshToken);

    const reuse = await request(app)
      .post(`${API}/auth/refresh`)
      .send({ refreshToken: session.refreshToken });
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const active = await prisma.refreshToken.count({
      where: { userId: session.userId, revokedAt: null },
    });
    expect(active).toBe(0);
  });

  it('should let only one of several concurrent refreshes succeed', async () => {
    const session = await registerAndLogin('race@example.com');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post(`${API}/auth/refresh`).send({ refreshToken: session.refreshToken }),
      ),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 401)).toHaveLength(4);
  });

  it('should keep projects and tasks private to their owner and enforce the status workflow', async () => {
    const owner = await registerAndLogin('owner@example.com');
    const stranger = await registerAndLogin('stranger@example.com');
    const ownerAuth = `Bearer ${owner.accessToken}`;

    const project = await request(app)
      .post(`${API}/projects`)
      .set('authorization', ownerAuth)
      .send({ name: 'Portfolio' });
    expect(project.status).toBe(201);
    const projectId = project.body.id as string;

    const task = await request(app)
      .post(`${API}/projects/${projectId}/tasks`)
      .set('authorization', ownerAuth)
      .send({ title: 'Write tests', priority: 'HIGH' });
    expect(task.status).toBe(201);
    const taskId = task.body.id as string;

    const foreignProject = await request(app)
      .get(`${API}/projects/${projectId}`)
      .set('authorization', `Bearer ${stranger.accessToken}`);
    expect(foreignProject.status).toBe(404);

    const foreignTask = await request(app)
      .get(`${API}/tasks/${taskId}`)
      .set('authorization', `Bearer ${stranger.accessToken}`);
    expect(foreignTask.status).toBe(404);

    const skipped = await request(app)
      .patch(`${API}/tasks/${taskId}/status`)
      .set('authorization', ownerAuth)
      .send({ status: 'DONE' });
    expect(skipped.status).toBe(422);
    expect(skipped.body.error.code).toBe('TASK_INVALID_TRANSITION');

    await request(app)
      .patch(`${API}/tasks/${taskId}/status`)
      .set('authorization', ownerAuth)
      .send({ status: 'IN_PROGRESS' });
    const done = await request(app)
      .patch(`${API}/tasks/${taskId}/status`)
      .set('authorization', ownerAuth)
      .send({ status: 'DONE' });
    expect(done.status).toBe(200);
    expect(done.body.completedAt).toEqual(expect.any(String));

    const listed = await request(app)
      .get(`${API}/projects/${projectId}/tasks?status=DONE`)
      .set('authorization', ownerAuth);
    expect(listed.status).toBe(200);
    expect(listed.body.meta.total).toBe(1);
  });

  it('should cascade a project delete to its tasks in the database', async () => {
    const owner = await registerAndLogin('cascade@example.com');
    const auth = `Bearer ${owner.accessToken}`;
    const project = await request(app)
      .post(`${API}/projects`)
      .set('authorization', auth)
      .send({ name: 'Temp' });
    const projectId = project.body.id as string;
    await request(app)
      .post(`${API}/projects/${projectId}/tasks`)
      .set('authorization', auth)
      .send({ title: 'Gone soon' });

    const deleted = await request(app)
      .delete(`${API}/projects/${projectId}`)
      .set('authorization', auth);

    expect(deleted.status).toBe(204);
    expect(await prisma.task.count()).toBe(0);
  });

  it('should reject a USER on admin routes and let an ADMIN change another role but not their own', async () => {
    const user = await registerAndLogin('plain@example.com');
    await registerAndLogin('boss@example.com');
    await prisma.user.update({ where: { email: 'boss@example.com' }, data: { role: 'ADMIN' } });
    const boss = await request(app)
      .post(`${API}/auth/login`)
      .send({ email: 'boss@example.com', password: PASSWORD });
    const adminAuth = `Bearer ${boss.body.accessToken as string}`;

    const forbidden = await request(app)
      .get(`${API}/admin/users`)
      .set('authorization', `Bearer ${user.accessToken}`);
    expect(forbidden.status).toBe(403);

    const listed = await request(app).get(`${API}/admin/users`).set('authorization', adminAuth);
    expect(listed.status).toBe(200);
    expect(listed.body.meta.total).toBe(2);

    const promoted = await request(app)
      .patch(`${API}/admin/users/${user.userId}/role`)
      .set('authorization', adminAuth)
      .send({ role: 'ADMIN' });
    expect(promoted.status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: user.userId } }))?.role).toBe('ADMIN');

    const bossId = (await prisma.user.findUnique({ where: { email: 'boss@example.com' } }))?.id;
    const own = await request(app)
      .patch(`${API}/admin/users/${bossId as string}/role`)
      .set('authorization', adminAuth)
      .send({ role: 'USER' });
    expect(own.status).toBe(422);
    expect(own.body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
  });

  it('should answer /health/ready with 200 while the database is reachable', async () => {
    const response = await request(app).get('/health/ready');

    expect(response.status).toBe(200);
  });
});
