import { describe, expect, it } from 'bun:test'

import { createCircuitBreaker } from '@/common/resilience'
import { captureLogs } from '@test/helpers/capture-logs'
import { eventually } from '@test/helpers/eventually'

function breakerWith(options: Partial<Parameters<typeof createCircuitBreaker>[0]> = {}) {
  const logs = captureLogs()
  const breaker = createCircuitBreaker({
    name: 'test',
    timeoutMs: 100,
    volumeThreshold: 2,
    resetTimeoutMs: 150,
    logger: logs.logger,
    ...options,
  })
  return { breaker, logs }
}

const fail = () => Promise.reject(new Error('dependency down'))

describe('circuit breaker', () => {
  it('passes results and errors through while closed', async () => {
    const { breaker } = breakerWith()

    expect(await breaker.execute(async () => 42)).toBe(42)
    await expect(breaker.execute(fail)).rejects.toThrow('dependency down')
    expect(breaker.state).toBe('closed')
    breaker.shutdown()
  })

  it('opens after repeated failures, then rejects without running the operation', async () => {
    const { breaker, logs } = breakerWith()
    await breaker.execute(fail).catch(() => {})
    await breaker.execute(fail).catch(() => {})
    expect(breaker.state).toBe('open')

    let ran = false
    await expect(
      breaker.execute(async () => {
        ran = true
        return 1
      }),
    ).rejects.toThrow()

    expect(ran).toBe(false)
    expect(logs.find('breaker.opened')).toHaveLength(1)
    expect(logs.find('breaker.opened')[0]?.level).toBe('warn')
    breaker.shutdown()
  })

  it('lets one trial call through after the reset time and closes again on success', async () => {
    const { breaker, logs } = breakerWith()
    await breaker.execute(fail).catch(() => {})
    await breaker.execute(fail).catch(() => {})
    expect(breaker.state).toBe('open')

    await eventually(() => breaker.state === 'halfOpen' || breaker.state === 'open', 500)
    await Bun.sleep(180)

    expect(await breaker.execute(async () => 'recovered')).toBe('recovered')
    expect(breaker.state).toBe('closed')
    expect(logs.find('breaker.halfOpen')).toHaveLength(1)
    expect(logs.find('breaker.closed')).toHaveLength(1)
    breaker.shutdown()
  })

  it('opens again if the trial call fails', async () => {
    const { breaker } = breakerWith()
    await breaker.execute(fail).catch(() => {})
    await breaker.execute(fail).catch(() => {})
    await Bun.sleep(180)

    await breaker.execute(fail).catch(() => {})
    expect(breaker.state).toBe('open')
    breaker.shutdown()
  })

  it('fails an operation that takes longer than the timeout', async () => {
    const { breaker } = breakerWith({ timeoutMs: 50 })
    const started = performance.now()

    await expect(
      breaker.execute(() => new Promise((resolve) => setTimeout(resolve, 1_000))),
    ).rejects.toThrow()
    expect(performance.now() - started).toBeLessThan(500)
    breaker.shutdown()
  })

  it('does not count expected errors as failures', async () => {
    const { breaker } = breakerWith({
      isExpectedError: (error) => (error as Error).message === 'not found',
    })

    for (let i = 0; i < 10; i++) {
      await breaker.execute(() => Promise.reject(new Error('not found'))).catch(() => {})
    }

    expect(breaker.state).toBe('closed')
    breaker.shutdown()
  })
})
