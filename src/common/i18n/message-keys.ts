import type faCommon from './locales/fa/common.json'
import type faErrors from './locales/fa/errors.json'

export type CommonKey = keyof typeof faCommon
export type ErrorsKey = keyof typeof faErrors

export type MessageKey = `common.${CommonKey}` | `errors.${ErrorsKey}`

export type MessageParams = Readonly<Record<string, string | number>>

export interface Catalog {
  readonly common: Readonly<Record<CommonKey, string>>
  readonly errors: Readonly<Record<ErrorsKey, string>>
}

export interface PartialCatalog {
  readonly common?: Readonly<Partial<Record<CommonKey, string>>>
  readonly errors?: Readonly<Partial<Record<ErrorsKey, string>>>
}
