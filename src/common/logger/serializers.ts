const MAX_CAUSE_DEPTH = 5

interface SerializedError {
  type: string
  message: string
  stack?: string
  code?: string
  cause?: unknown
}

export function serializeError(value: unknown, depth = 0): unknown {
  if (!(value instanceof Error)) return value

  const serialized: SerializedError = {
    type: value.name,
    message: value.message,
    ...(value.stack === undefined ? {} : { stack: value.stack }),
  }

  const code = (value as { code?: unknown }).code
  if (typeof code === 'string') serialized.code = code

  if (value.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
    serialized.cause = serializeError(value.cause, depth + 1)
  }
  return serialized
}
