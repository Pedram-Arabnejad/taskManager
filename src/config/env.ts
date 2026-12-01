import 'dotenv/config';
import { z } from 'zod';

/**
 * Every environment variable is validated once, at process start.
 * An invalid environment crashes the app with an explicit message instead of
 * failing later with an obscure runtime error.
 */
const PLACEHOLDER_SECRET_PATTERN = /change[-_ ]?me|replace[-_ ]?me|placeholder|your[-_ ]?secret/i;

function toOriginList(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL must not be empty'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(365).default(7),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) => toOriginList(value)),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Rate limits are part of the spec (auth 10/min, global 100/min). They are
  // optional env vars so tests and deployments can tune them without code changes.
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().positive().default(100),
  RATE_LIMIT_AUTH_MAX: z.coerce.number().int().positive().default(10),
  // Number of reverse proxies in front of the app. 0 = none (the default), so the
  // client address is the socket address and X-Forwarded-For is never trusted.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
});

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(
      `Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`,
    );
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`),
    );
  }

  // A copied example value must never sign production tokens.
  if (
    result.data.NODE_ENV === 'production' &&
    PLACEHOLDER_SECRET_PATTERN.test(result.data.JWT_ACCESS_SECRET)
  ) {
    throw new EnvValidationError([
      'JWT_ACCESS_SECRET: looks like a placeholder; set a random secret in production',
    ]);
  }

  return result.data;
}

function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `\n${message}\n\nFix your .env file (see .env.example) and start again.\n\n`,
    );
    process.exit(1);
  }
}

export const env: Env = loadEnv();
