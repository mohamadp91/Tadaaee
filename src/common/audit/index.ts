import type { Transaction } from '@/common/database'

export interface AuditEntry {
  readonly actorId: string | null
  readonly action: string
  readonly requestId: string
}

export interface AuditRecorder {
  record(entry: AuditEntry, tx?: Transaction): Promise<void>
}
