import type { HTTPException } from 'hono/http-exception'

import { AppError, type AppErrorKind, ErrorCode } from '@/common/errors'
import type { MessageKey } from '@/common/i18n'

import type { HttpStatus } from './http-status'

export const STATUS_BY_KIND: Readonly<Record<AppErrorKind, HttpStatus>> = {
  validation: 400,
  malformed: 400,
  unauthenticated: 401,
  forbidden: 403,
  notFound: 404,
  conflict: 409,
  payloadTooLarge: 413,
  unsupportedMediaType: 415,
  rateLimited: 429,
  unavailable: 503,
  internal: 500,
}

interface Presentation {
  readonly kind: AppErrorKind
  readonly code: string
  readonly messageKey: MessageKey
}

const PRESENTATION_BY_STATUS: Readonly<Record<number, Presentation>> = {
  400: {
    kind: 'malformed',
    code: ErrorCode.MALFORMED_REQUEST,
    messageKey: 'errors.malformedRequest',
  },
  401: {
    kind: 'unauthenticated',
    code: ErrorCode.UNAUTHENTICATED,
    messageKey: 'errors.unauthenticated',
  },
  403: { kind: 'forbidden', code: ErrorCode.FORBIDDEN, messageKey: 'errors.forbidden' },
  404: { kind: 'notFound', code: ErrorCode.NOT_FOUND, messageKey: 'errors.notFound' },
  405: {
    kind: 'malformed',
    code: ErrorCode.METHOD_NOT_ALLOWED,
    messageKey: 'errors.methodNotAllowed',
  },
  409: { kind: 'conflict', code: ErrorCode.CONFLICT, messageKey: 'errors.conflict' },
  413: {
    kind: 'payloadTooLarge',
    code: ErrorCode.PAYLOAD_TOO_LARGE,
    messageKey: 'errors.payloadTooLarge',
  },
  415: {
    kind: 'unsupportedMediaType',
    code: ErrorCode.UNSUPPORTED_MEDIA_TYPE,
    messageKey: 'errors.unsupportedMediaType',
  },
  429: { kind: 'rateLimited', code: ErrorCode.RATE_LIMITED, messageKey: 'errors.rateLimited' },
  503: {
    kind: 'unavailable',
    code: ErrorCode.SERVICE_UNAVAILABLE,
    messageKey: 'errors.serviceUnavailable',
  },
}

const SKIPPED_HEADERS = new Set(['content-type', 'content-length', 'transfer-encoding'])

export interface PresentedException {
  readonly error: AppError
  readonly status: HttpStatus
  readonly headers: Headers
}

export function presentHttpException(exception: HTTPException): PresentedException {
  const known = PRESENTATION_BY_STATUS[exception.status]
  const fallback: Presentation =
    exception.status >= 500
      ? { kind: 'internal', code: ErrorCode.INTERNAL_ERROR, messageKey: 'errors.internalError' }
      : {
          kind: 'malformed',
          code: ErrorCode.REQUEST_REJECTED,
          messageKey: 'errors.requestRejected',
        }
  const presentation = known ?? fallback

  const headers = new Headers()
  for (const [name, value] of exception.getResponse().headers) {
    if (!SKIPPED_HEADERS.has(name.toLowerCase())) headers.set(name, value)
  }

  return {
    error: new AppError(presentation.kind, presentation.code, presentation.messageKey, {
      cause: exception,
    }),
    status: exception.status,
    headers,
  }
}
