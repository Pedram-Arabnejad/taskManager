import type { RefreshToken } from '../entities/refresh-token';

export interface RefreshTokenRepository {
  create(token: RefreshToken): Promise<RefreshToken>;
  findByTokenHash(tokenHash: string): Promise<RefreshToken | null>;
  /** Persists revokedAt / replacedById of an already loaded token. */
  revoke(token: RefreshToken): Promise<void>;
  /**
   * Atomic compare-and-set used by rotation: revokes the token only if it is still
   * active and reports whether this call won. Two concurrent refreshes with the
   * same token can therefore never both succeed (spec 1.7).
   */
  revokeIfActive(tokenId: string, replacedById: string | null, now?: Date): Promise<boolean>;
  /** Reuse detection revokes every session of a user (spec 1.7, step 3). */
  revokeAllForUser(userId: string): Promise<void>;
  deleteExpired(now?: Date): Promise<number>;
}
