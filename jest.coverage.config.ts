import type { Config } from 'jest';

/**
 * Coverage run: unit and integration suites in one Jest invocation so the
 * thresholds apply to the merged report. `jest.config.ts` keeps the two
 * projects separate for the fast `test` / `test:integration` loops.
 */
const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/tests/helpers/env.setup.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  clearMocks: true,
  restoreMocks: true,
  testTimeout: 20000,
  testMatch: [
    '<rootDir>/tests/unit/**/*.spec.ts',
    '<rootDir>/tests/integration/**/*.e2e-spec.ts',
    '<rootDir>/tests/database/**/*.db-spec.ts',
  ],
  collectCoverageFrom: ['src/**/*.ts', '!src/server.ts', '!src/types/**'],
  coverageDirectory: 'coverage',
  // Spec 1.11 / 0.7: >= 70% overall, >= 85% for the domain and application layers.
  coverageThreshold: {
    global: { statements: 70, branches: 60, functions: 70, lines: 70 },
    './src/domain/': { statements: 85, branches: 85, functions: 85, lines: 85 },
    './src/application/': { statements: 85, branches: 85, functions: 85, lines: 85 },
  },
};

export default config;
