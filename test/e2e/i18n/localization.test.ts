import { describe, expect, it } from 'bun:test'

import { builtInCatalogs, createI18n, type MissingTranslation } from '@/common/i18n'
import { buildTestApp, TEST_PREFIX } from '@test/helpers/build-test-app'
import { type Envelope, readJson } from '@test/helpers/http'

const NOWHERE = '/api/v1/nowhere'
const fa = builtInCatalogs.fa.errors.routeNotFound
const en = builtInCatalogs.en.errors.routeNotFound

async function messageFor(acceptLanguage: string | undefined, env: Record<string, string> = {}) {
  const { request } = buildTestApp({ env })
  const response = await request(NOWHERE, {
    headers: acceptLanguage === undefined ? {} : { 'accept-language': acceptLanguage },
  })
  return { body: await readJson<Envelope>(response), headers: response.headers }
}

describe('locale selection', () => {
  it('uses the default locale (Persian) when no language is requested', async () => {
    const { body, headers } = await messageFor(undefined)

    expect(body.message).toBe(fa)
    expect(headers.get('content-language')).toBe('fa')
  })

  it.each([
    ['en', en],
    ['EN', en],
    ['en-US,en;q=0.9', en],
    ['fa-IR', fa],
    ['fa', fa],
    ['de', fa],
    ['de, en;q=0.5', en],
    ['en;q=0.5, fa;q=0.9', fa],
    ['fr;q=0.9, en;q=0.8', en],
    ['*', fa],
    ['en;q=0', fa],
    ['en;q=1.5', fa],
  ])('Accept-Language "%s" resolves to the expected message', async (header, expected) => {
    expect((await messageFor(header)).body.message).toBe(expected)
  })

  it.each([
    ['garbage', 'not a language ;;; ,,, ===='],
    ['an oversized header', `${'x'.repeat(600)},en`],
    ['a path-traversal attempt', '../../etc/passwd'],
    ['a prototype-pollution attempt', '__proto__,constructor'],
  ])('falls back to the default for %s', async (_label, header) => {
    expect((await messageFor(header)).body.message).toBe(fa)
  })

  it('looks only at the first 20 entries', async () => {
    const header = `${Array.from({ length: 24 }, (_unused, i) => `x${i}`).join(',')},en`
    expect((await messageFor(header)).body.message).toBe(fa)
  })

  it('follows a configured default locale', async () => {
    expect((await messageFor(undefined, { I18N_DEFAULT_LOCALE: 'en' })).body.message).toBe(en)
  })

  it('serves only configured locales', async () => {
    const { body } = await messageFor('en', { I18N_LOCALES: 'fa', I18N_DEFAULT_LOCALE: 'fa' })
    expect(body.message).toBe(fa)
  })

  it('declares the chosen language and that responses vary by it', async () => {
    const { headers } = await messageFor('en')

    expect(headers.get('content-language')).toBe('en')
    expect(headers.get('vary')).toContain('Accept-Language')
  })

  it('returns JSON that preserves Persian text byte for byte', async () => {
    const { request } = buildTestApp()
    const response = await request(NOWHERE)
    const text = await response.text()

    expect(response.headers.get('content-type')).toContain('application/json')
    expect(text).toContain(fa)
    expect((JSON.parse(text) as Envelope).message).toBe(fa)
  })
})

describe('translation fallback', () => {
  function incompleteEnglish() {
    const missing: MissingTranslation[] = []
    const i18n = createI18n({
      locales: ['fa', 'en'],
      defaultLocale: 'fa',
      catalogs: {
        fa: builtInCatalogs.fa,
        en: { common: builtInCatalogs.en.common, errors: { notFound: 'English not found' } },
      },
      onMissingTranslation: (entry) => missing.push(entry),
    })
    return { i18n, missing }
  }

  it('falls back to the default locale when a key is missing, and reports it', async () => {
    const { i18n, missing } = incompleteEnglish()
    const { request } = buildTestApp({ i18n })
    const response = await request(NOWHERE, { headers: { 'accept-language': 'en' } })

    expect((await readJson<Envelope>(response)).message).toBe(fa)
    expect(missing).toEqual([{ locale: 'en', key: 'errors.routeNotFound' }])
  })

  it('still uses the requested locale for keys it has', async () => {
    const { i18n, missing } = incompleteEnglish()
    const { request } = buildTestApp({ i18n })
    const response = await request(`${TEST_PREFIX}/errors/not-found`, {
      headers: { 'accept-language': 'en' },
    })

    expect((await readJson<Envelope>(response)).message).toBe('English not found')
    expect(missing).toHaveLength(0)
  })

  it('returns the key itself when no locale has it, and logs a warning', async () => {
    const app = buildTestApp()
    const response = await app.request(`${TEST_PREFIX}/errors/missing-key`)
    const body = await readJson<Envelope>(response)

    expect(response.status).toBe(404)
    expect(body.message).toBe('errors.doesNotExist')
    const [warning] = app.logs.find('i18n.missingTranslation')
    expect(warning?.key).toBe('errors.doesNotExist')
    expect(warning?.level).toBe('warn')
  })

  it('refuses to start when a configured locale has no catalog', () => {
    expect(() =>
      createI18n({
        locales: ['fa', 'xx'],
        defaultLocale: 'fa',
        catalogs: { fa: builtInCatalogs.fa },
      }),
    ).toThrow('xx')
  })
})
