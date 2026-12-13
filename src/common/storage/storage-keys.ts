import { generateId } from '@/common/ids'

export class InvalidStorageKeyError extends Error {
  constructor(reason: string) {
    super(`Invalid storage key: ${reason}`)
    this.name = 'InvalidStorageKeyError'
  }
}

const MAX_KEY_LENGTH = 255
const SEGMENT = '[a-z0-9][a-z0-9_-]*'
const PREFIX_PATTERN = new RegExp(`^${SEGMENT}(?:/${SEGMENT})*$`)
const KEY_PATTERN = new RegExp(`^${SEGMENT}(?:/${SEGMENT})*(?:\\.[a-z0-9]{1,10})?$`)
const EXTENSION_PATTERN = /^[a-z0-9]{1,10}$/

export function assertSafeKey(key: string): void {
  if (key.length === 0 || key.length > MAX_KEY_LENGTH) throw new InvalidStorageKeyError('length')
  if (!KEY_PATTERN.test(key)) throw new InvalidStorageKeyError('characters or shape')
}

export interface GenerateKeyOptions {
  readonly prefix: string
  readonly extension: string
  readonly now?: Date
}

export function generateStorageKey(options: GenerateKeyOptions): string {
  const extension = options.extension.toLowerCase()
  if (!PREFIX_PATTERN.test(options.prefix) || options.prefix.length > 64) {
    throw new InvalidStorageKeyError('prefix')
  }
  if (!EXTENSION_PATTERN.test(extension)) throw new InvalidStorageKeyError('extension')

  const now = options.now ?? new Date()
  const year = now.getUTCFullYear()
  const month = String(now.getUTCMonth() + 1).padStart(2, '0')
  const key = `${options.prefix}/${year}/${month}/${generateId()}.${extension}`

  assertSafeKey(key)
  return key
}
