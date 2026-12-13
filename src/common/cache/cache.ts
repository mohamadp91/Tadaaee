import type { ZodType } from 'zod'

export type CacheRead<T> =
  | { readonly status: 'hit'; readonly value: T }
  | { readonly status: 'miss' }
  | { readonly status: 'unavailable' }


export interface Cache {
  readonly enabled: boolean
  get<T>(key: string, schema: ZodType<T>): Promise<CacheRead<T>>
  set(key: string, value: unknown, ttlSeconds: number): Promise<boolean>
  delete(...keys: string[]): Promise<boolean>
  close(): Promise<void>
}

export const MAX_TTL_SECONDS = 7 * 24 * 60 * 60
export const MAX_VALUE_BYTES = 256 * 1024

const KEY_PATTERN = /^[A-Za-z0-9:_.-]{1,200}$/

export function assertValidKey(key: string): void {
  if (!KEY_PATTERN.test(key)) {
    throw new Error('Cache keys must be 1 to 200 characters from A-Z a-z 0-9 : _ . -')
  }
}

export function assertValidTtl(ttlSeconds: number): void {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_TTL_SECONDS) {
    throw new Error(`Cache TTL must be a whole number of seconds from 1 to ${MAX_TTL_SECONDS}`)
  }
}

export function serializeValue(value: unknown): string {
  const json = JSON.stringify(value)
  if (json === undefined) throw new Error('Cache values must be JSON-serializable')
  if (Buffer.byteLength(json) > MAX_VALUE_BYTES) {
    throw new Error(`Cache values are limited to ${MAX_VALUE_BYTES} bytes`)
  }
  return json
}

export function createDisabledCache(): Cache {
  return {
    enabled: false,
    get: async () => ({ status: 'unavailable' }),
    set: async () => false,
    delete: async () => false,
    close: async () => {},
  }
}
