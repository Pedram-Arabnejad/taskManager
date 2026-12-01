/**
 * Pure safety checks for the seed script. Nothing here touches the database or
 * the process: it only decides whether a seed run is allowed and with which
 * passwords. Error messages never contain a password or the connection string.
 */
export interface SeedSettings {
  readonly adminPassword: string;
  readonly demoPassword: string;
}

export class UnsafeSeedError extends Error {
  readonly reasons: readonly string[];

  constructor(reasons: readonly string[]) {
    super(`Refusing to seed the database:\n${reasons.map((reason) => `  - ${reason}`).join('\n')}`);
    this.name = 'UnsafeSeedError';
    this.reasons = reasons;
  }
}

const ALLOWED_NODE_ENVS: readonly string[] = ['development', 'test'];
/** `db` is the Docker Compose service name of the local development database. */
const LOCAL_DATABASE_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '::1', 'db'];
const MIN_SEED_PASSWORD_LENGTH = 12;
const KNOWN_WEAK_VALUES = new Set([
  'demouser123',
  'demouser1234',
  'password123',
  'password1234',
  'adminadmin123',
  'admin1234567',
  'taskflow1234',
]);
const PLACEHOLDER_PATTERN = /change[-_ ]?me|replace[-_ ]?me|placeholder|example/i;

function parseDatabaseHost(databaseUrl: string | undefined): string | null {
  if (databaseUrl === undefined || databaseUrl.trim().length === 0) {
    return null;
  }

  try {
    const hostname = new URL(databaseUrl).hostname.toLowerCase();
    const host =
      hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;

    return host.length > 0 ? host : null;
  } catch {
    return null;
  }
}

function allowedDatabaseHosts(env: NodeJS.ProcessEnv): string[] {
  const extra = (env.SEED_ALLOWED_DB_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host.length > 0);

  return [...LOCAL_DATABASE_HOSTS, ...extra];
}

function checkSeedPassword(
  name: string,
  value: string | undefined,
  reasons: string[],
): string | null {
  if (value === undefined || value.trim().length === 0) {
    reasons.push(`${name} must be set explicitly (there is no default)`);
    return null;
  }

  if (value.length < MIN_SEED_PASSWORD_LENGTH) {
    reasons.push(`${name} must be at least ${MIN_SEED_PASSWORD_LENGTH} characters long`);
    return null;
  }

  if (KNOWN_WEAK_VALUES.has(value.toLowerCase()) || PLACEHOLDER_PATTERN.test(value)) {
    reasons.push(`${name} is a well-known or placeholder value`);
    return null;
  }

  return value;
}

/**
 * Demo data and well-known accounts must never reach a real deployment, so the seed only runs
 * when NODE_ENV is development/test (or unset), the database host is local, and both seed
 * passwords were configured explicitly.
 */
export function resolveSeedSettings(env: NodeJS.ProcessEnv): SeedSettings {
  const reasons: string[] = [];
  const configuredNodeEnv = env.NODE_ENV?.trim() ?? '';
  const nodeEnv = configuredNodeEnv.length > 0 ? configuredNodeEnv : 'development';

  if (nodeEnv === 'production') {
    reasons.push('NODE_ENV is "production": the seed (admin and demo data) never runs there');
  } else if (!ALLOWED_NODE_ENVS.includes(nodeEnv)) {
    reasons.push(`NODE_ENV "${nodeEnv}" is not development or test`);
  }

  const host = parseDatabaseHost(env.DATABASE_URL);

  if (host === null) {
    reasons.push('DATABASE_URL is missing or is not a valid connection URL');
  } else if (!allowedDatabaseHosts(env).includes(host)) {
    reasons.push(
      `database host "${host}" is not local; list it in SEED_ALLOWED_DB_HOSTS only if it is a disposable database`,
    );
  }

  const adminPassword = checkSeedPassword('SEED_ADMIN_PASSWORD', env.SEED_ADMIN_PASSWORD, reasons);
  const demoPassword = checkSeedPassword('SEED_DEMO_PASSWORD', env.SEED_DEMO_PASSWORD, reasons);

  if (adminPassword !== null && adminPassword === demoPassword) {
    reasons.push('SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD must be different');
  }

  if (reasons.length > 0 || adminPassword === null || demoPassword === null) {
    throw new UnsafeSeedError(reasons);
  }

  return { adminPassword, demoPassword };
}
