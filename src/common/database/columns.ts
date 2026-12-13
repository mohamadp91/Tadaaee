import { timestamp, uuid } from 'drizzle-orm/pg-core'

import { generateId } from '@/common/ids'

export const idColumn = () => uuid('id').primaryKey().$defaultFn(generateId)


const instant = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3, mode: 'date' })

export const createdAtColumn = () => instant('created_at').notNull().defaultNow()

export const updatedAtColumn = () =>
  instant('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const timestamps = () => ({ createdAt: createdAtColumn(), updatedAt: updatedAtColumn() })
