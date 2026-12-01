import { randomUUID } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';

import { Role, User } from '../../src/domain/entities/user';
import { EmailAlreadyExistsError } from '../../src/domain/errors/domain-errors';
import { Email } from '../../src/domain/value-objects/email';
import { PrismaUserRepository } from '../../src/infrastructure/repositories/prisma-user.repository';
import { createTestPrismaClient, truncateAll } from '../helpers/database';

function newUser(email: string, name = 'Ali Rezaei', role: Role = Role.USER): User {
  return User.create({ email: Email.create(email), passwordHash: 'argon2-hash', name, role });
}

describe('PrismaUserRepository', () => {
  let prisma: PrismaClient;
  let users: PrismaUserRepository;

  beforeAll(() => {
    prisma = createTestPrismaClient();
    users = new PrismaUserRepository(prisma);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should read back every field when a created user is loaded by id', async () => {
    const created = await users.create(newUser('ali@example.com'));

    const found = await users.findById(created.id);

    expect(found).not.toBeNull();
    expect(found?.email.value).toBe('ali@example.com');
    expect(found?.name).toBe('Ali Rezaei');
    expect(found?.role).toBe(Role.USER);
    expect(found?.passwordHash).toBe('argon2-hash');
    expect(found?.createdAt.toISOString()).toBe(created.createdAt.toISOString());
  });

  it('should return null when the id does not exist', async () => {
    const found = await users.findById(randomUUID());

    expect(found).toBeNull();
  });

  it('should find the user when the email is looked up with different casing', async () => {
    await users.create(newUser('ali@example.com'));

    const found = await users.findByEmail(Email.create('  ALI@Example.com '));

    expect(found?.email.value).toBe('ali@example.com');
  });

  it('should reject a second user with EmailAlreadyExistsError when the email is already taken', async () => {
    await users.create(newUser('ali@example.com'));

    await expect(users.create(newUser('ALI@example.com', 'Someone Else'))).rejects.toBeInstanceOf(
      EmailAlreadyExistsError,
    );
  });

  it('should persist the new role when a user is updated', async () => {
    const user = await users.create(newUser('ali@example.com'));
    user.changeRole(Role.ADMIN);

    await users.update(user);

    const reloaded = await users.findById(user.id);
    expect(reloaded?.role).toBe(Role.ADMIN);
  });

  it('should paginate and search by email or name when users are listed', async () => {
    await users.create(newUser('ali@example.com', 'Ali'));
    await users.create(newUser('sara@example.com', 'Sara Ahmadi'));
    await users.create(newUser('reza@test.io', 'Reza Alizadeh'));

    const firstPage = await users.findMany({ search: 'ALI', page: { page: 1, limit: 1 } });
    const secondPage = await users.findMany({ search: 'ALI', page: { page: 2, limit: 1 } });
    const everyone = await users.findMany({ page: { page: 1, limit: 20 } });

    expect(firstPage.total).toBe(2);
    expect(firstPage.items).toHaveLength(1);
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.items[0]?.id).not.toBe(firstPage.items[0]?.id);
    expect(everyone.total).toBe(3);
  });
});
