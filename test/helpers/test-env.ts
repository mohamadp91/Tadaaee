export type TestEnv = Record<string, string | undefined>

/** A valid, quiet configuration for in-process tests. Override per test. */
export function testEnv(overrides: TestEnv = {}): TestEnv {
  return { NODE_ENV: 'test', LOG_LEVEL: 'silent', ...overrides }
}
