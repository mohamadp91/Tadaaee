import { sql } from 'drizzle-orm'

import type { DatabaseConfig } from '@/common/config'
import { createDatabase } from '@/common/database'

import { captureLogs } from './capture-logs'

/** A migrated, throwaway database with the application schema. */
export async function openAppDatabase(config: DatabaseConfig) {
  const logger = captureLogs().logger
  const admin = config.engine === 'postgres' ? createDatabase(config, { logger }) : undefined
  const name = `tadaee_app_${crypto.randomUUID().replaceAll('-', '')}`
  await admin?.db.execute(sql.raw(`CREATE DATABASE ${name}`))

  const connection = createDatabase(config.engine === 'postgres' ? { ...config, name } : config, {
    logger,
    allowMigrations: true,
  })
  await connection.migrate()

  return {
    connection,
    async destroy() {
      await connection.close()
      await admin?.db.execute(sql.raw(`DROP DATABASE ${name} WITH (FORCE)`))
      await admin?.close()
    },
  }
}
