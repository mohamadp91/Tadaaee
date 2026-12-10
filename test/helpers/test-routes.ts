import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'

import {
  type AppError,
  ConflictError,
  ForbiddenError,
  MalformedRequestError,
  NotFoundError,
  PayloadTooLargeError,
  RateLimitedError,
  ServiceUnavailableError,
  UnauthenticatedError,
  UnsupportedMediaTypeError,
} from '@/common/errors'
import {
  type ApiModule,
  type AppEnv,
  created,
  type ErrorTranslator,
  noContent,
  ok,
  paginated,
  validate,
} from '@/common/http'
import type { MessageKey } from '@/common/i18n'

/** A vendor-style error that only an `ErrorTranslator` knows how to present safely. */
export class FakeVendorError extends Error {
  constructor() {
    super('vendor connection string postgres://admin:hunter2@db.internal refused')
    this.name = 'FakeVendorError'
  }
}

export const fakeVendorTranslator: ErrorTranslator = (error) =>
  error instanceof FakeVendorError ? new ServiceUnavailableError({ cause: error }) : undefined

const registrationSchema = z
  .object({
    email: z.email(),
    name: z.string().min(2),
    age: z.number().int().min(18).max(120),
  })
  .strict()

const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(100) }).strict()

const ERRORS: Readonly<Record<string, () => AppError>> = {
  unauthenticated: () => new UnauthenticatedError(),
  forbidden: () => new ForbiddenError(),
  'not-found': () => new NotFoundError({ code: 'USER_NOT_FOUND' }),
  conflict: () => new ConflictError({ code: 'EMAIL_ALREADY_EXISTS' }),
  'rate-limited': () => new RateLimitedError(),
  unavailable: () => new ServiceUnavailableError(),
  malformed: () => new MalformedRequestError(),
  'payload-too-large': () => new PayloadTooLargeError(),
  'unsupported-media': () => new UnsupportedMediaTypeError(),
  // A key that exists in no catalog, to exercise the last-resort fallback.
  'missing-key': () => new NotFoundError({ messageKey: 'errors.doesNotExist' as MessageKey }),
}

/** Routes that exist only in tests, mounted at /api/v1/__test. */
export function createTestModule(): ApiModule {
  const routes = new Hono<AppEnv>()

  routes.get('/ok', (c) => ok(c, { hello: 'world' }))
  routes.post('/created', (c) => created(c, { id: 1 }))
  routes.get('/page', (c) =>
    paginated(c, { items: [1, 2], nextCursor: 'opaque', hasNextPage: true }),
  )
  routes.delete('/empty', (c) => noContent(c))

  routes.post('/echo-size', async (c) => ok(c, { length: (await c.req.text()).length }))

  routes.get('/errors/:kind', (c) => {
    const factory = ERRORS[c.req.param('kind')]
    if (factory === undefined) return c.text('unknown test error kind', 500)
    throw factory()
  })

  routes.get('/boom', () => {
    throw new Error('database password is hunter2')
  })
  routes.get('/boom-string', () => {
    throw 'plain string failure'
  })
  routes.get('/vendor-failure', () => {
    throw new FakeVendorError()
  })
  routes.get('/http-exception/:status', (c) => {
    const status = Number(c.req.param('status')) as ContentfulStatusCode
    throw new HTTPException(status, {
      message: 'internal detail that must not leak',
      res: new Response(null, { headers: { 'WWW-Authenticate': 'Bearer realm="tadaee"' } }),
    })
  })

  routes.post('/validate', validate('json', registrationSchema), (c) => ok(c, c.req.valid('json')))
  routes.get('/query', validate('query', querySchema), (c) => ok(c, c.req.valid('query')))

  return { basePath: '/__test', routes }
}
