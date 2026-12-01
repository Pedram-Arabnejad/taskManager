import jwt from 'jsonwebtoken';

import { env } from '../../../src/config/env';
import { Role } from '../../../src/domain/entities/user';
import { UnauthenticatedError } from '../../../src/domain/errors/domain-errors';
import { JwtTokenService } from '../../../src/infrastructure/security/jwt-token-service';

const USER_ID = '7d6a2f0e-3c1b-4a55-9d2e-0c5f1c9a8b11';
const MS_PER_DAY = 24 * 60 * 60 * 1000;

describe('JwtTokenService', () => {
  const service = new JwtTokenService();

  describe('access tokens', () => {
    it('should round-trip the user id and role when the token is valid', () => {
      const issued = service.issueAccessToken({ userId: USER_ID, role: Role.ADMIN });

      expect(service.verifyAccessToken(issued.token)).toEqual({
        userId: USER_ID,
        role: Role.ADMIN,
      });
    });

    it('should report the configured ttl as expiresIn', () => {
      const issued = service.issueAccessToken({ userId: USER_ID, role: Role.USER });

      expect(issued.expiresIn).toBe(env.JWT_ACCESS_TTL_SECONDS);
    });

    it('should sign with HS256 and carry the iss, sub, role, iat and exp claims', () => {
      const { token } = service.issueAccessToken({ userId: USER_ID, role: Role.USER });
      const decoded = jwt.decode(token, { complete: true });

      expect(decoded?.header.alg).toBe('HS256');
      expect(decoded?.payload).toEqual(
        expect.objectContaining({
          iss: 'taskflow',
          sub: USER_ID,
          role: Role.USER,
          iat: expect.any(Number),
          exp: expect.any(Number),
        }),
      );
    });

    it('should reject a token that was tampered with', () => {
      const { token } = service.issueAccessToken({ userId: USER_ID, role: Role.USER });
      const [header, payload, signature] = token.split('.');
      const forgedPayload = Buffer.from(
        JSON.stringify({ sub: USER_ID, role: Role.ADMIN, iss: 'taskflow' }),
      ).toString('base64url');

      expect(() => service.verifyAccessToken(`${header}.${forgedPayload}.${signature}`)).toThrow(
        UnauthenticatedError,
      );
      expect(payload).toBeDefined();
    });

    it('should reject a token signed with a different secret', () => {
      const token = jwt.sign({ role: Role.USER }, 'x'.repeat(40), {
        algorithm: 'HS256',
        issuer: 'taskflow',
        subject: USER_ID,
        expiresIn: 60,
      });

      expect(() => service.verifyAccessToken(token)).toThrow(UnauthenticatedError);
    });

    it('should reject an expired token', () => {
      const token = jwt.sign({ role: Role.USER }, env.JWT_ACCESS_SECRET, {
        algorithm: 'HS256',
        issuer: 'taskflow',
        subject: USER_ID,
        expiresIn: -10,
      });

      expect(() => service.verifyAccessToken(token)).toThrow(UnauthenticatedError);
    });

    it('should reject a token from another issuer', () => {
      const token = jwt.sign({ role: Role.USER }, env.JWT_ACCESS_SECRET, {
        algorithm: 'HS256',
        issuer: 'someone-else',
        subject: USER_ID,
        expiresIn: 60,
      });

      expect(() => service.verifyAccessToken(token)).toThrow(UnauthenticatedError);
    });

    it('should reject an unsigned token that uses the none algorithm', () => {
      const encode = (value: object): string =>
        Buffer.from(JSON.stringify(value)).toString('base64url');
      const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
        sub: USER_ID,
        role: Role.ADMIN,
        iss: 'taskflow',
      })}.`;

      expect(() => service.verifyAccessToken(token)).toThrow(UnauthenticatedError);
    });

    it('should reject a token whose role claim is unknown', () => {
      const token = jwt.sign({ role: 'SUPERUSER' }, env.JWT_ACCESS_SECRET, {
        algorithm: 'HS256',
        issuer: 'taskflow',
        subject: USER_ID,
        expiresIn: 60,
      });

      expect(() => service.verifyAccessToken(token)).toThrow(UnauthenticatedError);
    });

    it('should reject a token that has no subject', () => {
      const token = jwt.sign({ role: Role.USER }, env.JWT_ACCESS_SECRET, {
        algorithm: 'HS256',
        issuer: 'taskflow',
        expiresIn: 60,
      });

      expect(() => service.verifyAccessToken(token)).toThrow(UnauthenticatedError);
    });

    it('should reject a string that is not a jwt at all', () => {
      expect(() => service.verifyAccessToken('garbage')).toThrow(UnauthenticatedError);
    });
  });

  describe('refresh tokens', () => {
    it('should create an opaque base64url token of 48 random bytes', () => {
      const { token } = service.createRefreshToken(USER_ID);

      expect(token).toMatch(/^[A-Za-z0-9_-]{64}$/);
      expect(Buffer.from(token, 'base64url')).toHaveLength(48);
    });

    it('should create a different token every time', () => {
      const first = service.createRefreshToken(USER_ID);
      const second = service.createRefreshToken(USER_ID);

      expect(first.token).not.toBe(second.token);
      expect(first.tokenHash).not.toBe(second.tokenHash);
    });

    it('should expose the sha-256 hex digest of the token and never the token itself', () => {
      const { token, tokenHash } = service.createRefreshToken(USER_ID);

      expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(tokenHash).not.toBe(token);
      expect(service.hashRefreshToken(token)).toBe(tokenHash);
    });

    it('should hash the same input to the same digest when called twice', () => {
      expect(service.hashRefreshToken('abc')).toBe(service.hashRefreshToken('abc'));
      expect(service.hashRefreshToken('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    });

    it('should expire after the configured number of days when a clock is given', () => {
      const now = new Date('2026-01-01T00:00:00.000Z');
      const { expiresAt } = service.createRefreshToken(USER_ID, now);

      expect(expiresAt.getTime()).toBe(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * MS_PER_DAY);
      expect(service.refreshTokenExpiry(now)).toEqual(expiresAt);
    });

    it('should expire in the future when no clock is given', () => {
      expect(service.refreshTokenExpiry().getTime()).toBeGreaterThan(Date.now());
    });
  });
});
