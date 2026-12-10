import { afterEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pino from 'pino'

import { createLogger } from '@/common/logger'

const directories: string[] = []

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('logger with a real Pino destination', () => {
  it('writes redacted, parseable JSON lines to a file through sonic-boom', () => {
    const directory = mkdtempSync(join(tmpdir(), 'tadaee-logs-'))
    directories.push(directory)
    const file = join(directory, 'app.log')

    const destination = pino.destination({ dest: file, sync: true })
    const logger = createLogger({ level: 'info', destination })

    logger.info({ event: 'first', password: 'file-secret-1' }, 'First line')
    logger
      .child({ requestId: 'req-9' })
      .error({ event: 'second', err: new Error('boom') }, 'Second')
    destination.flushSync()

    const lines = readFileSync(file, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2)

    const [first, second] = lines.map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(first?.event).toBe('first')
    expect(first?.password).toBe('[REDACTED]')
    expect(second?.requestId).toBe('req-9')
    const err = second?.err as { message: string } | undefined
    expect(err?.message).toBe('boom')
    expect(readFileSync(file, 'utf8')).not.toContain('file-secret-1')
  })
})
