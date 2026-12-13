import { integer, pgTable, varchar } from 'drizzle-orm/pg-core'

import { idColumn, timestamps } from '@/common/database'

/** Tables used only by the database tests. Shaped like a real feature model. */
export const items = pgTable('items', {
  id: idColumn(),
  name: varchar({ length: 100 }).notNull().unique('items_name_unique'),
  ...timestamps(),
})

export const counters = pgTable('counters', {
  name: varchar({ length: 40 }).primaryKey(),
  value: integer().notNull().default(0),
})
