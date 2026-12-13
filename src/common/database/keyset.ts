import { asc, desc, type SQL, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'

import type { CursorKey } from '@/common/pagination'

export type SortDirection = 'asc' | 'desc'

export interface KeysetColumns {
  readonly createdAt: PgColumn
  readonly id: PgColumn
}

export function keysetCondition(
  columns: KeysetColumns,
  direction: SortDirection,
  cursor: CursorKey | undefined,
): SQL | undefined {
  if (cursor === undefined) return undefined

  const operator = direction === 'desc' ? sql.raw('<') : sql.raw('>')
  const instant = cursor.createdAt.toISOString()

  return sql`(${columns.createdAt}, ${columns.id}) ${operator} (${instant}::timestamptz, ${cursor.id}::uuid)`
}

export function keysetOrder(columns: KeysetColumns, direction: SortDirection): [SQL, SQL] {
  const order = direction === 'desc' ? desc : asc
  return [order(columns.createdAt), order(columns.id)]
}
