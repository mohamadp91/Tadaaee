import type { Context } from 'hono'

import type { AppError } from '@/common/errors'
import type { Translator } from '@/common/i18n'

import type { AppEnv } from './app-env'
import { STATUS_BY_KIND } from './error-mapping'
import type { HttpStatus } from './http-status'

export interface ErrorResponseDetail {
  field: string
  code: string
  message: string
}

export interface ErrorResponseBody {
  status: HttpStatus
  message: string
  code: string
  timestamp: Date
  path: string
  details?: ErrorResponseDetail[]
}

export interface BuildErrorResponseOptions {
  readonly status?: HttpStatus
  readonly headers?: Headers
  readonly translator?: Translator
}


export function buildErrorResponse(
  c: Context<AppEnv>,
  error: AppError,
  options: BuildErrorResponseOptions = {},
): Response {
  const translate = options.translator ?? c.var.t
  const status = options.status ?? STATUS_BY_KIND[error.kind]

  const body: ErrorResponseBody = {
    status,
    message: translate(error.messageKey, error.messageParams),
    code: error.code,
    timestamp: new Date(),
    path: c.req.path,
  }

  if (error.details.length > 0) {
    body.details = error.details.map((detail) => ({
      field: detail.field,
      code: detail.code,
      message: translate(detail.messageKey, detail.params),
    }))
  }

  for (const [name, value] of options.headers ?? []) c.header(name, value)
  return c.json(body, status)
}
