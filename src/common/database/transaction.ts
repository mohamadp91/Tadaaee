import type { Database } from './database'
import { findSqlState } from './sql-state'

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

export type IsolationLevel = 'read committed' | 'repeatable read' | 'serializable'

export interface TransactionOptions {
  readonly isolationLevel?: IsolationLevel
  readonly maxRetries?: number
}

const SERIALIZATION_FAILURE = '40001'
const DEADLOCK_DETECTED = '40P01'
const BASE_DELAY_MS = 20

function isRetryable(error: unknown): boolean {
  const state = findSqlState(error)
  return state === SERIALIZATION_FAILURE || state === DEADLOCK_DETECTED
}

export async function runInTransaction<T>(
  db: Database,
  work: (tx: Transaction) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2

  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(
        work,
        options.isolationLevel === undefined
          ? undefined
          : { isolationLevel: options.isolationLevel },
      )
    } catch (error) {
      if (attempt >= maxRetries || !isRetryable(error)) throw error
      await Bun.sleep(Math.random() * BASE_DELAY_MS * 2 ** attempt)
    }
  }
}
