import { resolveSeedSettings, UnsafeSeedError } from '../../../prisma/seed-guard';

const ADMIN_SECRET = 'admin-seed-passphrase-1';
const DEMO_SECRET = 'demo-seed-passphrase-2';

function safeEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://app:url-secret-value@localhost:5432/taskflow_test',
    SEED_ADMIN_PASSWORD: ADMIN_SECRET,
    SEED_DEMO_PASSWORD: DEMO_SECRET,
    ...overrides,
  };
}

function failureOf(env: NodeJS.ProcessEnv): UnsafeSeedError {
  try {
    resolveSeedSettings(env);
  } catch (error) {
    if (error instanceof UnsafeSeedError) {
      return error;
    }

    throw error;
  }

  throw new Error('expected the seed to be rejected');
}

describe('resolveSeedSettings', () => {
  it('should return both passwords when the environment is safe', () => {
    expect(resolveSeedSettings(safeEnv())).toEqual({
      adminPassword: ADMIN_SECRET,
      demoPassword: DEMO_SECRET,
    });
  });

  it.each([['test'], [undefined]])('should accept NODE_ENV %s', (nodeEnv) => {
    expect(() => resolveSeedSettings(safeEnv({ NODE_ENV: nodeEnv }))).not.toThrow();
  });

  it.each([
    ['localhost', 'postgresql://app:pw@localhost:5432/taskflow'],
    ['127.0.0.1', 'postgresql://app:pw@127.0.0.1:5432/taskflow'],
    ['[::1]', 'postgresql://app:pw@[::1]:5432/taskflow'],
    ['the compose db service', 'postgresql://app:pw@db:5432/taskflow'],
  ])('should accept the local database host %s', (_label, databaseUrl) => {
    expect(() => resolveSeedSettings(safeEnv({ DATABASE_URL: databaseUrl }))).not.toThrow();
  });

  it('should reject NODE_ENV=production', () => {
    const error = failureOf(safeEnv({ NODE_ENV: 'production' }));

    expect(error.reasons.join(' ')).toMatch(/production/);
  });

  it('should reject an unknown NODE_ENV', () => {
    const error = failureOf(safeEnv({ NODE_ENV: 'staging' }));

    expect(error.reasons.join(' ')).toMatch(/staging/);
  });

  it.each([[undefined], [''], ['   ']])(
    'should reject a missing SEED_DEMO_PASSWORD (%p) instead of using a default',
    (value) => {
      const error = failureOf(safeEnv({ SEED_DEMO_PASSWORD: value }));

      expect(error.reasons.join(' ')).toMatch(/SEED_DEMO_PASSWORD must be set explicitly/);
    },
  );

  it('should reject a missing SEED_ADMIN_PASSWORD', () => {
    const error = failureOf(safeEnv({ SEED_ADMIN_PASSWORD: undefined }));

    expect(error.reasons.join(' ')).toMatch(/SEED_ADMIN_PASSWORD must be set explicitly/);
  });

  it('should reject the old default demo password because it is too short', () => {
    const error = failureOf(safeEnv({ SEED_DEMO_PASSWORD: 'DemoUser123' }));

    expect(error.reasons.join(' ')).toMatch(/at least 12 characters/);
  });

  it.each([['Password1234'], ['change-me-please-now'], ['example-password-value']])(
    'should reject the well-known or placeholder password %s',
    (value) => {
      const error = failureOf(safeEnv({ SEED_ADMIN_PASSWORD: value }));

      expect(error.reasons.join(' ')).toMatch(/well-known or placeholder/);
    },
  );

  it('should reject identical admin and demo passwords', () => {
    const error = failureOf(safeEnv({ SEED_DEMO_PASSWORD: ADMIN_SECRET }));

    expect(error.reasons.join(' ')).toMatch(/must be different/);
  });

  it.each([
    ['a hostname', 'postgresql://app:pw@prod-db.internal.example.com:5432/taskflow'],
    ['a private address', 'postgresql://app:pw@10.0.0.5:5432/taskflow'],
  ])('should reject a non-local database (%s)', (_label, databaseUrl) => {
    const error = failureOf(safeEnv({ DATABASE_URL: databaseUrl }));

    expect(error.reasons.join(' ')).toMatch(/is not local/);
  });

  it.each([[undefined], [''], ['not a url']])('should reject DATABASE_URL %p', (value) => {
    const error = failureOf(safeEnv({ DATABASE_URL: value }));

    expect(error.reasons.join(' ')).toMatch(/DATABASE_URL/);
  });

  it('should allow a remote host only when it is listed explicitly', () => {
    const env = safeEnv({
      DATABASE_URL: 'postgresql://app:pw@scratch-db.example.net:5432/taskflow',
      SEED_ALLOWED_DB_HOSTS: 'other.example.net, Scratch-DB.example.net',
    });

    expect(() => resolveSeedSettings(env)).not.toThrow();
  });

  it('should still reject production when the host is explicitly allowed', () => {
    const env = safeEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:pw@scratch-db.example.net:5432/taskflow',
      SEED_ALLOWED_DB_HOSTS: 'scratch-db.example.net',
    });

    expect(failureOf(env).reasons.join(' ')).toMatch(/production/);
  });

  it('should report every problem at once', () => {
    const error = failureOf({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:pw@prod-db.example.com:5432/taskflow',
    });

    expect(error.reasons).toHaveLength(4);
  });

  it('should never leak a password or the connection credentials in the message', () => {
    const error = failureOf(
      safeEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://app:url-secret-value@prod-db.example.com:5432/taskflow',
        SEED_ADMIN_PASSWORD: 'short-pw',
        SEED_DEMO_PASSWORD: DEMO_SECRET,
      }),
    );

    expect(error.message).not.toContain('short-pw');
    expect(error.message).not.toContain(DEMO_SECRET);
    expect(error.message).not.toContain('url-secret-value');
  });
});
