import { Argon2PasswordHasher } from '../../../src/infrastructure/security/argon2-password-hasher';

describe('Argon2PasswordHasher', () => {
  const hasher = new Argon2PasswordHasher();
  const plain = 'correct-horse-9';

  it('should produce an argon2id hash that does not contain the plain text', async () => {
    const hash = await hasher.hash(plain);

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain(plain);
  });

  it('should produce a different hash for the same password when hashed twice', async () => {
    const first = await hasher.hash(plain);
    const second = await hasher.hash(plain);

    expect(first).not.toBe(second);
  });

  it('should verify successfully when the password matches the hash', async () => {
    const hash = await hasher.hash(plain);

    await expect(hasher.verify(hash, plain)).resolves.toBe(true);
  });

  it('should fail verification when the password is wrong', async () => {
    const hash = await hasher.hash(plain);

    await expect(hasher.verify(hash, 'another-pass-1')).resolves.toBe(false);
  });

  it('should return false instead of throwing when the stored hash is malformed', async () => {
    await expect(hasher.verify('not-a-real-hash', plain)).resolves.toBe(false);
    await expect(hasher.verify('', plain)).resolves.toBe(false);
  });
});
