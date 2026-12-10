import type { MessageKey, MessageParams } from '@/common/i18n'

import { ErrorCode } from './error-codes'

export type AppErrorKind =
  | 'validation'
  | 'malformed'
  | 'unauthenticated'
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'payloadTooLarge'
  | 'unsupportedMediaType'
  | 'rateLimited'
  | 'unavailable'
  | 'internal'

export interface ErrorDetail {
  readonly field: string
  readonly code: string
  readonly messageKey: MessageKey
  readonly params?: MessageParams
}

export interface AppErrorOptions {
  readonly code?: string
  readonly messageKey?: MessageKey
  readonly messageParams?: MessageParams
  readonly details?: readonly ErrorDetail[]
  readonly cause?: unknown
}

export class AppError extends Error {
  readonly kind: AppErrorKind
  readonly code: string
  readonly messageKey: MessageKey
  readonly messageParams: MessageParams | undefined
  readonly details: readonly ErrorDetail[]

  constructor(
    kind: AppErrorKind,
    code: string,
    messageKey: MessageKey,
    options: AppErrorOptions = {},
  ) {
    super(code, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = new.target.name
    this.kind = kind
    this.code = options.code ?? code
    this.messageKey = options.messageKey ?? messageKey
    this.messageParams = options.messageParams
    this.details = options.details ?? []
  }
}

export class ValidationError extends AppError {
  constructor(details: readonly ErrorDetail[], options: AppErrorOptions = {}) {
    super('validation', ErrorCode.VALIDATION_ERROR, 'errors.validationFailed', {
      ...options,
      details,
    })
  }
}

export class MalformedRequestError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('malformed', ErrorCode.MALFORMED_REQUEST, 'errors.malformedRequest', options)
  }
}

export class UnauthenticatedError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('unauthenticated', ErrorCode.UNAUTHENTICATED, 'errors.unauthenticated', options)
  }
}

export class ForbiddenError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('forbidden', ErrorCode.FORBIDDEN, 'errors.forbidden', options)
  }
}

export class NotFoundError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('notFound', ErrorCode.NOT_FOUND, 'errors.notFound', options)
  }
}

export class ConflictError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('conflict', ErrorCode.CONFLICT, 'errors.conflict', options)
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('payloadTooLarge', ErrorCode.PAYLOAD_TOO_LARGE, 'errors.payloadTooLarge', options)
  }
}

export class UnsupportedMediaTypeError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super(
      'unsupportedMediaType',
      ErrorCode.UNSUPPORTED_MEDIA_TYPE,
      'errors.unsupportedMediaType',
      options,
    )
  }
}

export class RateLimitedError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('rateLimited', ErrorCode.RATE_LIMITED, 'errors.rateLimited', options)
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('unavailable', ErrorCode.SERVICE_UNAVAILABLE, 'errors.serviceUnavailable', options)
  }
}

export class InternalError extends AppError {
  constructor(options: AppErrorOptions = {}) {
    super('internal', ErrorCode.INTERNAL_ERROR, 'errors.internalError', options)
  }
}
