const MAX_DEPTH = 5

function walk<T>(error: unknown, pick: (candidate: object) => T | undefined): T | undefined {
  let current: unknown = error
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    if (typeof current !== 'object' || current === null) return undefined
    const found = pick(current)
    if (found !== undefined) return found
    current = (current as { cause?: unknown }).cause
  }
  return undefined
}

export function findSqlState(error: unknown): string | undefined {
  return walk(error, (candidate) => {
    const code = (candidate as { code?: unknown }).code
    return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : undefined
  })
}

export function findClientErrorCode(error: unknown): string | undefined {
  return walk(error, (candidate) => {
    const code = (candidate as { code?: unknown }).code
    return typeof code === 'string' && /^[A-Z_]{5,}$/.test(code) ? code : undefined
  })
}

export function findConstraintName(error: unknown): string | undefined {
  return walk(error, (candidate) => {
    const record = candidate as { constraint_name?: unknown; constraint?: unknown }
    const name = record.constraint_name ?? record.constraint
    return typeof name === 'string' ? name : undefined
  })
}
