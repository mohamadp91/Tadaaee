import type { Logger } from '@/common/logger'

export interface ReadinessCheck {
  readonly name: string
  check(): Promise<boolean>
}

export interface ReadinessOptions {
  readonly timeoutMs: number
  readonly logger: Logger
}

async function runCheck(check: ReadinessCheck, options: ReadinessOptions): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined

  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), options.timeoutMs)
  })

  try {
    const outcome = await Promise.race([check.check(), timeout])
    if (outcome === 'timeout') {
      options.logger.warn(
        { event: 'readiness.timeout', check: check.name, timeoutMs: options.timeoutMs },
        'Readiness check timed out',
      )
      return false
    }
    if (!outcome) {
      options.logger.warn(
        { event: 'readiness.failed', check: check.name },
        'Readiness check failed',
      )
    }
    return outcome
  } catch (err) {
    options.logger.warn(
      { event: 'readiness.error', check: check.name, err },
      'Readiness check threw an error',
    )
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function runReadinessChecks(
  checks: readonly ReadinessCheck[],
  options: ReadinessOptions,
): Promise<boolean> {
  const results = await Promise.all(checks.map((check) => runCheck(check, options)))
  return results.every(Boolean)
}
