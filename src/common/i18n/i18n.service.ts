import { resolveLocale } from './locale-resolver'
import type { MessageKey, MessageParams, PartialCatalog } from './message-keys'

export type Translator = (key: MessageKey, params?: MessageParams) => string

export interface MissingTranslation {
  readonly locale: string
  readonly key: string
}

export interface CreateI18nOptions {
  readonly locales: readonly string[]
  readonly defaultLocale: string
  readonly catalogs: Readonly<Record<string, PartialCatalog>>
  readonly onMissingTranslation?: (missing: MissingTranslation) => void
}

export interface I18n {
  readonly locales: readonly string[]
  readonly defaultLocale: string
  resolveLocale(acceptLanguage: string | undefined): string
  translator(locale: string): Translator
}

const PLACEHOLDER = /\{(\w+)\}/g

function lookup(catalog: PartialCatalog | undefined, key: string): string | undefined {
  const separator = key.indexOf('.')
  if (separator < 0) return undefined
  const namespace = key.slice(0, separator)
  const name = key.slice(separator + 1)
  if (namespace !== 'common' && namespace !== 'errors') return undefined
  const messages: Readonly<Record<string, string | undefined>> | undefined = catalog?.[namespace]
  if (messages === undefined || !Object.hasOwn(messages, name)) return undefined
  return messages[name]
}

function interpolate(template: string, params: MessageParams | undefined): string {
  if (params === undefined) return template
  return template.replace(PLACEHOLDER, (placeholder, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : placeholder,
  )
}

export function createI18n(options: CreateI18nOptions): I18n {
  const { locales, defaultLocale, catalogs, onMissingTranslation } = options

  if (locales.length === 0) throw new Error('At least one locale must be configured')
  if (!locales.includes(defaultLocale)) {
    throw new Error(`The default locale "${defaultLocale}" is not among the configured locales`)
  }
  for (const locale of locales) {
    if (!Object.hasOwn(catalogs, locale)) {
      throw new Error(`No translation catalog is available for the configured locale "${locale}"`)
    }
  }

  const translatorFor = (requested: string): Translator => {
    const locale = locales.includes(requested) ? requested : defaultLocale

    return (key, params) => {
      const inLocale = lookup(catalogs[locale], key)
      if (inLocale !== undefined) return interpolate(inLocale, params)

      onMissingTranslation?.({ locale, key })
      const inDefault = locale === defaultLocale ? undefined : lookup(catalogs[defaultLocale], key)
      return inDefault !== undefined ? interpolate(inDefault, params) : key
    }
  }

  return {
    locales,
    defaultLocale,
    resolveLocale: (acceptLanguage) =>
      resolveLocale(acceptLanguage, { supported: locales, defaultLocale }),
    translator: translatorFor,
  }
}
