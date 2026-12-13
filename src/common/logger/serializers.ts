const MAX_CAUSE_DEPTH = 5
const MAX_QUERY_LENGTH = 1000

interface SerializedError {
  type: string
  message: string
  stack?: string
  code?: string
  query?: string
  cause?: unknown
}

function isWrappedQueryError(error: Error): error is Error & { query: string } {
  const record = error as { query?: unknown }
  return (
    typeof record.query === 'string' &&
    'params' in error &&
    error.message.startsWith('Failed query:')
  )
}

export function serializeError(value: unknown, depth = 0): unknown {
  if (!(value instanceof Error)) return value

  if (isWrappedQueryError(value)) {
    const wrapped: SerializedError = {
      type: 'DatabaseQueryError',
      message: 'Database query failed',
      query: value.query.slice(0, MAX_QUERY_LENGTH),
    }
    if (value.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
      wrapped.cause = serializeError(value.cause, depth + 1)
    }
    return wrapped
  }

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
