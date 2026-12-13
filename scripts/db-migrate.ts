import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { loadConfig } from '@/common/config'
import { createDatabase, DEFAULT_MIGRATIONS_FOLDER } from '@/common/database'
import { createLogger } from '@/common/logger'

function argValue(flag: string): string | undefined {
  const args = process.argv.slice(2)
  const index = args.indexOf(flag)
  return index >= 0 ? args[index + 1] : undefined
}

const folder = resolve(argValue('--folder') ?? DEFAULT_MIGRATIONS_FOLDER)

let config: ReturnType<typeof loadConfig>
try {
  config = loadConfig()
} catch (err) {
  console.error(err instanceof Error ? err.message : 'Invalid configuration')
  process.exit(1)
}

const logger = createLogger({ level: config.logging.level, base: { task: 'db-migrate' } })
const connection = createDatabase(config.database, { logger, allowMigrations: true })

let exitCode = 0
try {
  if (!existsSync(join(folder, 'meta', '_journal.json'))) {
    logger.info({ event: 'db.noMigrations', folder }, 'No migrations found; nothing to apply')
  } else if (!(await connection.check())) {
    exitCode = 1
  } else {
    await connection.migrate(folder)
  }
} catch {
  // connection.migrate has already logged the failure with its cause.
  exitCode = 1
} finally {
  await connection.close()
}

process.exit(exitCode)
