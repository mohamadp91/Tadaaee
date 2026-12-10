import type { ErrorHandler, NotFoundHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { ZodError } from 'zod'

import { AppError, ErrorCode, InternalError, NotFoundError, ValidationError } from '@/common/errors'
import type { I18n } from '@/common/i18n'
import type { Logger } from '@/common/logger'

import { type AppEnv, readVariables } from './app-env'
import { buildErrorResponse } from './error-response'
import { presentHttpException, STATUS_BY_KIND } from './error-mapping'
import type { HttpStatus } from './http-status'
import { zodIssuesToDetails } from './validation'


export type ErrorTranslator = (error: unknown) => AppError | undefined

export interface ErrorHandlerDependencies {
  readonly logger: Logger
  readonly i18n: I18n
  readonly translators?: readonly ErrorTranslator[]
}

interface ResolvedError {
  readonly error: AppError
  readonly status: HttpStatus
  readonly headers?: Headers
}

function resolveError(error: unknown, translators: readonly ErrorTranslator[]): ResolvedError {
  if (error instanceof AppError) return { error, status: STATUS_BY_KIND[error.kind] }

  if (error instanceof ZodError) {
    const validation = new ValidationError(zodIssuesToDetails(error.issues), { cause: error })
    return { error: validation, status: STATUS_BY_KIND.validation }
  }

  if (error instanceof HTTPException) return presentHttpException(error)

  for (const translate of translators) {
    const translated = translate(error)
    if (translated !== undefined) {
      return { error: translated, status: STATUS_BY_KIND[translated.kind] }
    }
  }

  return { error: new InternalError({ cause: error }), status: STATUS_BY_KIND.internal }
}

export function createErrorHandler(deps: ErrorHandlerDependencies): ErrorHandler<AppEnv> {
  const translators = deps.translators ?? []

  return (error, c) => {
    const variables = readVariables(c)
    const translator = variables.t ?? deps.i18n.translator(deps.i18n.defaultLocale)
    const resolved = resolveError(error, translators)

    if (resolved.status >= 500) {
      const log = variables.logger ?? deps.logger
      try {
        log.error(
          {
            event: 'request.failed',
            requestId: variables.requestId,
            method: c.req.method,
            path: c.req.path,
            errorCode: resolved.error.code,
            err: error,
          },
          'Request failed with a server error',
        )
      } catch {
        console.error('[app-api] failed to write a server error log line')
      }
    }

    return buildErrorResponse(c, resolved.error, {
      status: resolved.status,
      translator,
      ...(resolved.headers === undefined ? {} : { headers: resolved.headers }),
    })
  }
}

export function createNotFoundHandler(
  deps: Pick<ErrorHandlerDependencies, 'i18n'>,
): NotFoundHandler<AppEnv> {
  return (c) => {
    const translator = readVariables(c).t ?? deps.i18n.translator(deps.i18n.defaultLocale)
    const error = new NotFoundError({
      code: ErrorCode.ROUTE_NOT_FOUND,
      messageKey: 'errors.routeNotFound',
    })
    return buildErrorResponse(c, error, { translator })
  }
}
