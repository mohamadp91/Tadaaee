const MAX_HEADER_LENGTH = 512
const MAX_ENTRIES = 20
const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/
const QUALITY = /^\s*q\s*=\s*(\d(?:\.\d{0,3})?)\s*$/i

export interface LocaleResolverOptions {
  readonly supported: readonly string[]
  readonly defaultLocale: string
}

interface Candidate {
  readonly tag: string
  readonly quality: number
  readonly index: number
}

function parseAcceptLanguage(header: string): string[] {
  const candidates: Candidate[] = []

  header
    .split(',')
    .slice(0, MAX_ENTRIES)
    .forEach((entry, index) => {
      const [rawTag, ...params] = entry.split(';')
      const tag = rawTag?.trim() ?? ''
      if (tag !== '*' && !LANGUAGE_TAG.test(tag)) return

      let quality = 1
      for (const param of params) {
        const match = QUALITY.exec(param)
        if (match?.[1] !== undefined) quality = Number(match[1])
      }
      if (quality <= 0 || quality > 1) return

      candidates.push({ tag: tag.toLowerCase(), quality, index })
    })

  return candidates
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map((candidate) => candidate.tag)
}

export function resolveLocale(header: string | undefined, options: LocaleResolverOptions): string {
  if (header === undefined || header.length === 0 || header.length > MAX_HEADER_LENGTH) {
    return options.defaultLocale
  }

  for (const tag of parseAcceptLanguage(header)) {
    if (tag === '*') return options.defaultLocale
    if (options.supported.includes(tag)) return tag
    const language = tag.split('-')[0]
    if (language !== undefined && options.supported.includes(language)) return language
  }

  return options.defaultLocale
}
