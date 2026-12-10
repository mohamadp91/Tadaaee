import type { Context } from 'hono'

import type { MessageKey, MessageParams } from '@/common/i18n'

import type { AppEnv } from './app-env'
import { HttpStatus } from './http-status'

export interface ApiResponse<T = unknown> {
  status: HttpStatus
  message: string
  code: string
  timestamp: Date
  path: string
  data?: T
}

export class SuccessResponse<T = unknown> implements ApiResponse<T> {
  status: HttpStatus
  message: string
  code: string
  timestamp: Date
  path: string
  data?: T

  constructor({
    status = HttpStatus.OK,
    code = 'SUCCESS',
    message,
    timestamp = new Date(),
    path,
    data,
  }: Partial<ApiResponse<T>> & { message: string; path: string; data: T }) {
    this.status = status
    this.code = code
    this.timestamp = timestamp
    this.message = message
    this.path = path
    this.data = data
  }
}

export interface Paginated<T> {
  readonly items: readonly T[]
  readonly nextCursor: string | null
  readonly hasNextPage: boolean
}

export interface SuccessOptions {
  readonly code?: string
  readonly messageKey?: MessageKey
  readonly messageParams?: MessageParams
}

function respond<T>(
  c: Context<AppEnv>,
  status: typeof HttpStatus.OK | typeof HttpStatus.CREATED,
  data: T,
  options: SuccessOptions,
): Response {
  const defaultKey: MessageKey = status === HttpStatus.CREATED ? 'common.created' : 'common.success'
  const body = new SuccessResponse({
    status,
    code: options.code ?? 'SUCCESS',
    message: c.var.t(options.messageKey ?? defaultKey, options.messageParams),
    path: c.req.path,
    data,
  })
  return c.json(body, status)
}

export function ok<T>(c: Context<AppEnv>, data: T, options: SuccessOptions = {}): Response {
  return respond(c, HttpStatus.OK, data, options)
}

export function created<T>(c: Context<AppEnv>, data: T, options: SuccessOptions = {}): Response {
  return respond(c, HttpStatus.CREATED, data, options)
}

export function paginated<T>(
  c: Context<AppEnv>,
  page: Paginated<T>,
  options: SuccessOptions = {},
): Response {
  return ok(
    c,
    { items: [...page.items], nextCursor: page.nextCursor, hasNextPage: page.hasNextPage },
    options,
  )
}

export function noContent(c: Context<AppEnv>): Response {
  return c.body(null, 204)
}
