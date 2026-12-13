import CircuitBreaker from 'opossum'

import type { Logger } from '@/common/logger'

export type BreakerState = 'closed' | 'open' | 'halfOpen'

export interface CircuitBreakerOptions {
  readonly name: string
  readonly timeoutMs: number
  readonly logger: Logger
  readonly errorThresholdPercentage?: number
  readonly volumeThreshold?: number
  readonly resetTimeoutMs?: number
  readonly isExpectedError?: (error: unknown) => boolean
}

export interface Breaker {
  execute<T>(operation: () => Promise<T>): Promise<T>
  readonly state: BreakerState
  shutdown(): void
}

export function createCircuitBreaker(options: CircuitBreakerOptions): Breaker {
  const { name, logger } = options

  const breaker = new CircuitBreaker<[() => Promise<unknown>], unknown>(
    (operation) => operation(),
    {
      name,
      timeout: options.timeoutMs,
      errorThresholdPercentage: options.errorThresholdPercentage ?? 50,
      volumeThreshold: options.volumeThreshold ?? 3,
      resetTimeout: options.resetTimeoutMs ?? 10_000,
      ...(options.isExpectedError === undefined ? {} : { errorFilter: options.isExpectedError }),
    },
  )

  breaker.on('open', () =>
    logger.warn({ event: 'breaker.opened', breaker: name }, 'Circuit breaker opened'),
  )
  breaker.on('halfOpen', () =>
    logger.info({ event: 'breaker.halfOpen', breaker: name }, 'Circuit breaker is trying a call'),
  )
  breaker.on('close', () =>
    logger.info({ event: 'breaker.closed', breaker: name }, 'Circuit breaker closed'),
  )

  return {
    execute: async <T>(operation: () => Promise<T>) => (await breaker.fire(operation)) as T,
    get state(): BreakerState {
      if (breaker.opened) return 'open'
      return breaker.halfOpen ? 'halfOpen' : 'closed'
    },
    shutdown: () => breaker.shutdown(),
  }
}
