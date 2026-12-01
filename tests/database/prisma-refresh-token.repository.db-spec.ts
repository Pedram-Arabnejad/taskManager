import { createHash, randomBytes } from 'node:crypto';

import type { PrismaClient } from '@prisma/client';

import { RefreshToken } from '../../src/domain/entities/refresh-token';
import { User } from '../../src/domain/entities/user';
import { Email } from '../../src/domain/value-objects/email';
import { PrismaHealthProbe } from '../../src/infrastructure/database/prisma-health-probe';
import { PrismaRefreshTokenRepository } from '../../src/infrastructure/repositories/prisma-refresh-token.repository';
import { PrismaUserRepository } from '../../src/infrastructure/repositories/prisma-user.repository';
import { createTestPrismaClient, truncateAll } from '../helpers/database';

const DAY_MS = 24 * 60 * 60 * 1000;

function hashOf(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

describe('PrismaRefreshTokenRepository', () => {
  let prisma: PrismaClient;
  let tokens: PrismaRefreshTokenRepository;
  let userId: string;

  function issue(expiresInMs = 7 * DAY_MS): RefreshToken {
    return RefreshToken.issue({
      userId,
      tokenHash: hashOf(randomBytes(48).toString('base64url')),
      expiresAt: new Date(Date.now() + expiresInMs),
    });
  }

  beforeAll(() => {
    prisma = createTestPrismaClient();
    tokens = new PrismaRefreshTokenRepository(prisma);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    const user = await new PrismaUserRepository(prisma).create(
      User.create({
        email: Email.create('owner@example.com'),
        passwordHash: 'hash',
        name: 'Owner',
      }),
    );
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should find the token by its hash when it was created', async () => {
    const token = await tokens.create(issue());

    const found = await tokens.findByTokenHash(token.tokenHash);

    expect(found?.id).toBe(token.id);
    expect(found?.userId).toBe(userId);
    expect(found?.isActive()).toBe(true);
  });

  it('should return null when no token has the given hash', async () => {
    expect(await tokens.findByTokenHash(hashOf('unknown'))).toBeNull();
  });

  it('should persist revokedAt and replacedById when a token is rotated', async () => {
    const original = await tokens.create(issue());
    const replacement = await tokens.create(issue());
    original.revoke(replacement.id);

    await tokens.revoke(original);

    const reloaded = await tokens.findByTokenHash(original.tokenHash);
    expect(reloaded?.isRevoked()).toBe(true);
    expect(reloaded?.replacedById).toBe(replacement.id);
  });

  it('should let exactly one caller revoke an active token when several race for it', async () => {
    const token = await tokens.create(issue());
    const replacement = await tokens.create(issue());

    const outcomes = await Promise.all(
      Array.from({ length: 8 }, () => tokens.revokeIfActive(token.id, replacement.id)),
    );

    expect(outcomes.filter(Boolean)).toHaveLength(1);

    const reloaded = await tokens.findByTokenHash(token.tokenHash);
    expect(reloaded?.isRevoked()).toBe(true);
    expect(reloaded?.replacedById).toBe(replacement.id);
    expect(await tokens.revokeIfActive(token.id, null)).toBe(false);
  });

  it('should revoke every active token of the user when reuse is detected', async () => {
    const first = await tokens.create(issue());
    const second = await tokens.create(issue());

    await tokens.revokeAllForUser(userId);

    expect((await tokens.findByTokenHash(first.tokenHash))?.isRevoked()).toBe(true);
    expect((await tokens.findByTokenHash(second.tokenHash))?.isRevoked()).toBe(true);
  });

  it('should delete only expired tokens when cleaning up', async () => {
    const expired = await tokens.create(issue(-DAY_MS));
    const active = await tokens.create(issue());

    const removed = await tokens.deleteExpired();

    expect(removed).toBe(1);
    expect(await tokens.findByTokenHash(expired.tokenHash)).toBeNull();
    expect(await tokens.findByTokenHash(active.tokenHash)).not.toBeNull();
  });

  it('should cascade to the tokens when the user is deleted', async () => {
    const token = await tokens.create(issue());

    await prisma.user.delete({ where: { id: userId } });

    expect(await tokens.findByTokenHash(token.tokenHash)).toBeNull();
  });
});

describe('PrismaHealthProbe', () => {
  it('should report ready when the database answers SELECT 1', async () => {
    const prisma = createTestPrismaClient();

    try {
      await expect(new PrismaHealthProbe(prisma).isReady()).resolves.toBe(true);
    } finally {
      await prisma.$disconnect();
    }
  });
});
