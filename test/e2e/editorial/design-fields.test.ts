import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { type EditorialApp, poem, startEditorialApp } from '@test/helpers/editorial-app'

let t: EditorialApp
beforeAll(async () => {
  t = await startEditorialApp()
})
afterAll(() => t.close())

describe('fields the design needs', () => {
  it('returns snippets, counts, ratings and the text author', async () => {
    const author = await t.admin.send('POST', '/admin/authors', { slug: 'a', name: 'A' })
    const item = await t.admin.send('POST', '/admin/content', {
      ...poem('verse', author.data.id),
      textAuthor: 'حافظ',
    })
    await t.admin.send('POST', `/admin/content/${item.data.id}/publish`)

    const q = encodeURIComponent('سطر')
    const found = await t.visit<{
      items: { contentAuthor: string; ratingCount: number; snippet: { highlights: number[][] } }[]
    }>(`/search?q=${q}`)
    expect(found.data.items[0]).toMatchObject({ contentAuthor: 'حافظ', ratingCount: 0 })
    expect(found.data.items[0]?.snippet.highlights).toHaveLength(1)

    const counts = await t.visit<{ total: number }>(`/search/counts?q=${q}`)
    expect(counts.data.total).toBe(1)

    const admin = await t.admin.send<{ total: number; published: number }>(
      'GET',
      '/admin/content/counts',
    )
    expect(admin.data).toMatchObject({ total: 1, published: 1 })
  })
})
