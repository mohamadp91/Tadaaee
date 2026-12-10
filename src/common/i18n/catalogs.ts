import enCommon from './locales/en/common.json'
import enErrors from './locales/en/errors.json'
import faCommon from './locales/fa/common.json'
import faErrors from './locales/fa/errors.json'
import type { Catalog } from './message-keys'

export const builtInCatalogs = {
  fa: { common: faCommon, errors: faErrors },
  en: { common: enCommon, errors: enErrors },
} satisfies Record<string, Catalog>
