import { deleteDeadSessions } from '@/api'
import { loadConfig } from '@/common/config'
import { createDatabase } from '@/common/database'
import { createLogger } from '@/common/logger'

const config = loadConfig()
const logger = createLogger({ level: config.logging.level, base: { task: 'db-cleanup' } })
const connection = createDatabase(config.database, { logger })

let exitCode = 0
try {
  const sessions = await deleteDeadSessions(connection.db)
  logger.info({ event: 'db.cleanupCompleted', sessions }, 'Database cleanup completed')
} catch (err) {
  logger.error({ event: 'db.cleanupFailed', err }, 'Database cleanup failed')
  exitCode = 1
} finally {
  await connection.close()
}
process.exit(exitCode)
