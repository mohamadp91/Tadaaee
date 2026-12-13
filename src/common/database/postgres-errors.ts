import {
  type AppError,
  ConflictError,
  MalformedRequestError,
  ServiceUnavailableError,
} from '@/common/errors'
import type { MessageKey } from '@/common/i18n'

import { findClientErrorCode, findConstraintName, findSqlState } from './sql-state'

export interface ConstraintMapping {
  readonly code: string
  readonly messageKey?: MessageKey
}

export interface PostgresErrorTranslatorOptions {
  readonly constraints?: Readonly<Record<string, ConstraintMapping>>
}

const UNAVAILABLE_STATES = new Set(['40001', '40P01', '57014', '57P01', '57P02', '57P03'])

const UNAVAILABLE_CLIENT_CODES = new Set([
  'CONNECT_TIMEOUT',
  'CONNECTION_CLOSED',
  'CONNECTION_DESTROYED',
  'CONNECTION_ENDED',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
])

const BAD_VALUE_STATES = new Set(['22P02', '22001', '22003', '22007', '22008'])

export function createPostgresErrorTranslator(options: PostgresErrorTranslatorOptions = {}) {
  const constraints = options.constraints ?? {}

  return (error: unknown): AppError | undefined => {
    const state = findSqlState(error)

    if (state === '23505' || state === '23503') {
      const name = findConstraintName(error)
      const mapped = name === undefined ? undefined : constraints[name]
      return new ConflictError({
        ...(mapped === undefined ? {} : { code: mapped.code }),
        ...(mapped?.messageKey === undefined ? {} : { messageKey: mapped.messageKey }),
        cause: error,
      })
    }

    if (state !== undefined && BAD_VALUE_STATES.has(state)) {
      return new MalformedRequestError({ cause: error })
    }

    const unavailableState =
      state !== undefined &&
      (UNAVAILABLE_STATES.has(state) || state.startsWith('08') || state.startsWith('53'))
    const clientCode = findClientErrorCode(error)
    if (
      unavailableState ||
      (clientCode !== undefined && UNAVAILABLE_CLIENT_CODES.has(clientCode))
    ) {
      return new ServiceUnavailableError({ cause: error })
    }

    return undefined
  }
}
