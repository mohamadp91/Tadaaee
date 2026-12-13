import { z } from 'zod'

import { MAX_CURSOR_LENGTH } from './cursor'

export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100

export const pageQueryShape = {
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
}

export const pageQuerySchema = z.strictObject(pageQueryShape)

export interface Page<T> {
  readonly items: readonly T[]
  readonly nextCursor: string | null
  readonly hasNextPage: boolean
}

export function toPage<T>(
  rows: readonly T[],
  limit: number,
  cursorOf: (row: T) => string,
): Page<T> {
  const hasNextPage = rows.length > limit
  const items = hasNextPage ? rows.slice(0, limit) : rows
  const last = items.at(-1)

  return {
    items,
    nextCursor: hasNextPage && last !== undefined ? cursorOf(last) : null,
    hasNextPage,
  }
}
