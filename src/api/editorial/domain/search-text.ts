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

type Block = Extract<Body, { type: 'story' }>['blocks'][number]

function blockText(block: Block): string {
  const runs = 'content' in block ? [block.content] : 'items' in block ? block.items : []
  return runs
    .map((spans) => spans.map((s) => s.text).join(''))
    .concat(runs.flat().flatMap((s) => s.footnote ?? []))
    .join(' ')
}

const plainText = (body: Body): string =>
  body.type === 'poem'
    ? body.stanzas.flatMap((stanza) => stanza.lines).join(' ')
    : body.blocks.map(blockText).join(' ')

/** Stores half-space words both joined and split, so either spelling matches. */
export function buildSearchText(item: {
  title: string
  summary?: string | null
  body: Body
}): string {
  const text = normalizePersian([item.title, item.summary ?? '', plainText(item.body)].join(' '))
  return `${text.replaceAll('\u200c', '')} ${text.replaceAll('\u200c', ' ')}`
}

export function buildSnippet(body: Body, summary: string | null, query: string) {
  const source = [summary ?? '', plainText(body)].join(' ').trim()

  // Normalize one character at a time, remembering where each came from.
  let normalized = ''
  const origin: number[] = []
  let at = 0
  for (const char of source) {
    for (const out of normalizePersian(char).replaceAll('\u200c', '')) {
      normalized += out
      origin.push(at)
    }
    at += char.length
  }

  const matches: [number, number][] = []
  for (const token of searchTokens(query)) {
    const found = normalized.indexOf(token)
    const first = origin[found]
    const last = origin[found + token.length - 1]
    if (found >= 0 && first !== undefined && last !== undefined) matches.push([first, last + 1])
  }
  matches.sort((a, b) => a[0] - b[0])

  const start = Math.max(0, (matches[0]?.[0] ?? 0) - 60)
  const text = source.slice(start, start + 180)
  const highlights = matches
    .filter(([from, to]) => from >= start && to <= start + text.length)
    .map(([from, to]) => [from - start, to - start])

  return { text, highlights }
}

export const searchTokens = (query: string): string[] =>
  normalizePersian(query).replaceAll('\u200c', '').split(/\s+/).filter(Boolean).slice(0, 6)
