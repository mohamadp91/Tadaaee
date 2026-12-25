import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { sign, verify } from 'hono/jwt'
import { z } from 'zod'

import { ForbiddenError, UnauthenticatedError } from '@/common/errors'
import { type AppEnv, noContent, ok, type Principal, validate } from '@/common/http'
import { createCsrf } from '@/common/security'

import {
  ACCESS_TTL_SECONDS,
  type AuthService,
  SESSION_TTL_SECONDS,
} from '../application/auth.service'

const REFRESH_PATH = '/api/v1/admin/auth'

const signInBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(128),
})

export interface AuthRoutesOptions {
  readonly jwtSecret: string
  readonly csrfSecret: string
  readonly secureCookies: boolean
  readonly allowedOrigins: readonly string[]
}

export function createAuthRoutes(service: AuthService, options: AuthRoutesOptions) {
  const secure = options.secureCookies
  const accessCookie = secure ? '__Host-tadaee_access' : 'tadaee_access'
  const refreshCookie = secure ? '__Secure-tadaee_refresh' : 'tadaee_refresh'
  const cookie = { httpOnly: true, secure, sameSite: 'Lax' } as const

  const csrf = createCsrf({
    secret: options.csrfSecret,
    allowedOrigins: options.allowedOrigins,
    secureCookie: secure,
    sameSite: 'Lax',
    maxAgeSeconds: SESSION_TTL_SECONDS,
    getSessionId: (c) => c.var.auth?.sessionId ?? getCookie(c, refreshCookie)?.split('.')[0],
  })

  const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
    const token = getCookie(c, accessCookie)
    if (!token) throw new UnauthenticatedError()

    const payload = await verify(token, options.jwtSecret, 'HS256').catch(() => {
      throw new UnauthenticatedError()
    })
    const session =
      typeof payload.sid === 'string' ? await service.authenticate(payload.sid) : undefined
    if (!session) throw new UnauthenticatedError()

    c.set('auth', session.principal)
    await next()
  }

  const startCookies = async (c: Context<AppEnv>, principal: Principal, refreshToken: string) => {
    const now = Math.floor(Date.now() / 1000)
    const access = await sign(
      {
        sub: principal.userId,
        sid: principal.sessionId,
        iat: now,
        exp: now + ACCESS_TTL_SECONDS,
      },
      options.jwtSecret,
      'HS256',
    )
    setCookie(c, accessCookie, access, { ...cookie, path: '/', maxAge: ACCESS_TTL_SECONDS })
    setCookie(c, refreshCookie, refreshToken, {
      ...cookie,
      path: REFRESH_PATH,
      maxAge: SESSION_TTL_SECONDS,
    })
    c.header('Cache-Control', 'no-store')
    return csrf.issue(c, principal.sessionId)
  }

  const routes = new Hono<AppEnv>()

  routes.post('/sign-in', validate('json', signInBody), async (c) => {
    const origin = c.req.header('origin')
    if (origin !== undefined && !options.allowedOrigins.includes(origin)) throw new ForbiddenError()

    const { email, password } = c.req.valid('json')
    const result = await service.signIn(email, password, c.var.requestId)
    const csrfToken = await startCookies(c, result.principal, result.refreshToken)
    return ok(c, { user: result.user, csrfToken })
  })

  routes.post('/refresh', async (c) => {
    const origin = c.req.header('origin')
    if (origin === undefined || !options.allowedOrigins.includes(origin)) throw new ForbiddenError()

    const token = getCookie(c, refreshCookie)
    if (!token) throw new UnauthenticatedError()

    const result = await service.refresh(token, c.var.requestId)
    const csrfToken = await startCookies(c, result.principal, result.refreshToken)
    return ok(c, { user: result.user, csrfToken })
  })

  routes.post('/logout', authenticate, csrf.protect, async (c) => {
    await service.logout(c.var.auth, c.var.requestId)
    deleteCookie(c, accessCookie, { path: '/', secure })
    deleteCookie(c, refreshCookie, { path: REFRESH_PATH, secure })
    return noContent(c)
  })

  routes.get('/me', authenticate, async (c) => {
    const session = await service.authenticate(c.var.auth.sessionId)
    if (!session) throw new UnauthenticatedError()
    c.header('Cache-Control', 'no-store')
    return ok(c, { user: session.user })
  })

  return { routes, authenticate, csrf }
}
