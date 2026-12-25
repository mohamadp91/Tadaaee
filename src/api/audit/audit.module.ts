import type { AuditRecorder } from '@/common/audit'
import type { Database } from '@/common/database'

import { auditEvents } from './infrastructure/audit.model'

export function createAuditRecorder(db: Database): AuditRecorder {
  return {
    async record(entry, tx) {
      await (tx ?? db).insert(auditEvents).values(entry)
    },
  }
}
