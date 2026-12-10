import type { MiddlewareHandler } from 'hono'

import type { AppEnv } from '@/common/http'
import type { I18n } from '@/common/i18n'

export function locale(i18n: I18n): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const resolved = i18n.resolveLocale(c.req.header('accept-language'))

    c.set('locale', resolved)
    c.set('t', i18n.translator(resolved))
    c.header('Content-Language', resolved)
    c.header('Vary', 'Accept-Language', { append: true })
    await next()
  }
}
