import { type Application, buildApplication, type BuildApplicationOptions } from '@/main'

import { type CapturedLogs, captureLogs } from './capture-logs'
import { createFakeDatabase } from './fake-database'
import { createTestModule, fakeVendorTranslator } from './test-routes'
import { type TestEnv, testEnv } from './test-env'

export interface TestAppOptions extends Omit<BuildApplicationOptions, 'env' | 'logger'> {
  readonly env?: TestEnv
}

export interface TestApp extends Application {
  readonly logs: CapturedLogs
  /** Sends a request through the full middleware chain, with no network involved. */
  request(path: string, init?: RequestInit): Promise<Response>
}

export const TEST_PREFIX = '/api/v1/__test'

/** Builds the real application with captured logs and the test-only routes mounted. */
export function buildTestApp(options: TestAppOptions = {}): TestApp {
  const logs = captureLogs()
  const application = buildApplication({
    ...options,
    env: testEnv(options.env),
    logger: logs.logger,
    database: options.database ?? createFakeDatabase(),
    modules: [createTestModule(), ...(options.modules ?? [])],
    errorTranslators: [fakeVendorTranslator, ...(options.errorTranslators ?? [])],
  })

  return {
    ...application,
    logs,
    request: (path, init) => Promise.resolve(application.app.request(path, init)),
  }
}
