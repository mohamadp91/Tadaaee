import { z } from 'zod'

import { MalformedRequestError } from '@/common/errors'

/** The position of a row in a `(created_at, id)` ordering. */
export interface CursorKey {
  readonly createdAt: Date
  readonly id: string
}

export const MAX_CURSOR_LENGTH = 200

const BASE64_URL = /^[A-Za-z0-9_-]+$/

const MAX_TIME = 8_640_000_000_000_000

const cursorSchema = z.strictObject({
  v: z.literal(1),
  t: z.number().int().min(0).max(MAX_TIME),
  i: z.uuid(),
})

export class InvalidCursorError extends MalformedRequestError {
  constructor(options: { cause?: unknown } = {}) {
    super({ code: 'INVALID_CURSOR', messageKey: 'errors.invalidCursor', ...options })
  }
}

export function encodeCursor(key: CursorKey): string {
  const payload = { v: 1, t: key.createdAt.getTime(), i: key.id }
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

export function decodeCursor(token: string): CursorKey {
  if (token.length === 0 || token.length > MAX_CURSOR_LENGTH || !BASE64_URL.test(token)) {
    throw new InvalidCursorError()
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
  } catch (cause) {
    throw new InvalidCursorError({ cause })
  }

  const result = cursorSchema.safeParse(parsed)
  if (!result.success) throw new InvalidCursorError({ cause: result.error })

  return { createdAt: new Date(result.data.t), id: result.data.i }
}
