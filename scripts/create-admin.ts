import { createAdmin } from '@/api'
import { loadConfig } from '@/common/config'
import { createDatabase } from '@/common/database'
import { createLogger } from '@/common/logger'

const config = loadConfig()
const logger = createLogger({ level: config.logging.level, base: { task: 'create-admin' } })
const connection = createDatabase(config.database, { logger })

let exitCode = 0
try {
  await createAdmin(connection.db, {
    email: process.env.ADMIN_EMAIL ?? '',
    password: process.env.ADMIN_PASSWORD ?? '',
    displayName: process.env.ADMIN_NAME ?? 'Admin',
  })
  logger.info({ event: 'admin.created' }, 'Admin account created')
} catch (err) {
  logger.error({ event: 'admin.createFailed', err }, 'Could not create the admin account')
  exitCode = 1
} finally {
  await connection.close()
}
process.exit(exitCode)
