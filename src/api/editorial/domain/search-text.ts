import type { Body } from './body'

const DIGITS = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'

export function normalizePersian(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[۰-۹٠-٩]/g, (digit) => String(DIGITS.indexOf(digit) % 10))
    .toLowerCase()
}

const plainText = (body: Body): string =>
  body.type === 'poem'
    ? body.stanzas.flatMap((stanza) => stanza.lines).join(' ')
    : body.blocks
        .map((block) => ('content' in block ? block.content.map((s) => s.text).join('') : ''))
        .join(' ')

/** Stores half-space words both joined and split, so either spelling matches. */
export function buildSearchText(item: {
  title: string
  summary?: string | null
  body: Body
}): string {
  const text = normalizePersian([item.title, item.summary ?? '', plainText(item.body)].join(' '))
  return `${text.replaceAll('\u200c', '')} ${text.replaceAll('\u200c', ' ')}`
}

export const searchTokens = (query: string): string[] =>
  normalizePersian(query).replaceAll('\u200c', '').split(/\s+/).filter(Boolean).slice(0, 6)
