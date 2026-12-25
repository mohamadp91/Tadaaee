import { createHmac } from 'node:crypto'
import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { ForbiddenError } from '@/common/errors'
import type { AppEnv } from '@/common/http'

import { generateToken, safeEqual } from './secrets'

export interface CsrfOptions {
  readonly secret: string
  readonly allowedOrigins: readonly string[]
  readonly secureCookie: boolean
  readonly sameSite: 'Strict' | 'Lax' | 'None'
  readonly maxAgeSeconds?: number
  readonly getSessionId: (c: Context<AppEnv>) => string | undefined
}

export interface Csrf {
  issue(c: Context<AppEnv>, sessionId: string): string
  protect: MiddlewareHandler<AppEnv>
  clear(c: Context<AppEnv>): void
}

const COOKIE_NAME = 'tadaee_csrf'

function signature(secret: string, sessionId: string, nonce: string): string {
  return createHmac('sha256', secret).update(`${sessionId}.${nonce}`).digest('base64url')
}

export function createCsrf(options: CsrfOptions): Csrf {
  const cookieName = options.secureCookie ? `__Host-${COOKIE_NAME}` : COOKIE_NAME
  const cookieOptions = {
    httpOnly: true,
    secure: options.secureCookie,
    sameSite: options.sameSite,
    path: '/',
    ...(options.maxAgeSeconds === undefined ? {} : { maxAge: options.maxAgeSeconds }),
  } as const

  return {
    issue(c: Context<AppEnv>, sessionId: string): string {
      const nonce = generateToken()
      const token = `${sessionId}.${nonce}.${signature(options.secret, sessionId, nonce)}`
      setCookie(c, cookieName, token, cookieOptions)
      return token
    },

    protect: (async (c, next) => {
      if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next()
      const origin = c.req.header('origin')
      if (origin === undefined || !options.allowedOrigins.includes(origin)) {
        throw new ForbiddenError()
      }

      const cookie = getCookie(c, cookieName)
      const header = c.req.header('x-csrf-token')
      const sessionId = options.getSessionId(c)
      if (!cookie || !header || !sessionId || !safeEqual(cookie, header)) {
        throw new ForbiddenError()
      }

      const [tokenSessionId, nonce, suppliedSignature, ...extra] = cookie.split('.')
      if (
        !tokenSessionId ||
        !nonce ||
        !suppliedSignature ||
        extra.length > 0 ||
        tokenSessionId !== sessionId ||
        !safeEqual(suppliedSignature, signature(options.secret, tokenSessionId, nonce))
      ) {
        throw new ForbiddenError()
      }

      await next()
    }) as MiddlewareHandler<AppEnv>,

    clear(c: Context<AppEnv>): void {
      deleteCookie(c, cookieName, { path: '/', secure: options.secureCookie })
    },
  }
}
